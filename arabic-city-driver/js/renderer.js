'use strict';
// WebGL 2 renderer: two shadow cascades, a textured/lit HDR scene pass with
// MSAA, alpha-to-coverage foliage, procedural sky, bloom and tone mapping.

const WORLD_LAYERS = [
  'white', 'asphalt', 'sidewalk', 'grass', 'facadeSpanish', 'facadeDeco', 'facadeGlass', 'facadeStucco',
  'barkPalm', 'barkTree', 'storefront', 'facadeModern', 'roofGravel', 'roofTile', 'awning', 'signs',
  'carDecals', 'billboards', 'sand', 'stucco', 'water', 'carGlass', 'carPaint', 'chrome',
];
const L = Object.fromEntries(WORLD_LAYERS.map((n, i) => [n, i]));
const FOLIAGE_LAYERS = ['frond', 'frondDry', 'canopy', 'crown'];
const F = Object.fromEntries(FOLIAGE_LAYERS.map((n, i) => [n, i]));

// [specular strength, specular power, reflectivity, kind]
// kind: 1 = only dark window texels reflect, 4 = water.
const SURFACE = {
  white: [0.06, 16, 0, 0], asphalt: [0.14, 36, 0, 0], sidewalk: [0.05, 16, 0, 0], grass: [0, 1, 0, 0],
  facadeSpanish: [0.05, 24, 0.55, 1], facadeDeco: [0.08, 32, 0.6, 1], facadeGlass: [0.5, 220, 0.5, 0],
  facadeStucco: [0.05, 24, 0.5, 1], barkPalm: [0.02, 8, 0, 0], barkTree: [0.02, 8, 0, 0],
  storefront: [0.12, 40, 0.45, 1], facadeModern: [0.15, 60, 0.65, 1], roofGravel: [0, 1, 0, 0],
  roofTile: [0.08, 20, 0, 0], awning: [0.04, 12, 0, 0], signs: [0.15, 40, 0, 0], carDecals: [0.25, 60, 0.04, 0],
  billboards: [0.1, 32, 0, 0], sand: [0, 1, 0, 0], stucco: [0.03, 16, 0, 0], water: [1.0, 250, 1.0, 4],
  carGlass: [1.0, 320, 0.7, 0], carPaint: [0.6, 140, 0.16, 0], chrome: [0.9, 90, 0.55, 0],
};

const QUALITY = {
  high: { maxDpr: 1.5, scale: 1, samples: 4, shadow: 2048, pcf: 1, bloom: true, lod: 120, propDist: 420 },
  medium: { maxDpr: 1, scale: 1, samples: 4, shadow: 1536, pcf: 1, bloom: true, lod: 80, propDist: 300 },
  low: { maxDpr: 1, scale: 0.75, samples: 0, shadow: 1024, pcf: 0, bloom: false, lod: 45, propDist: 220 },
};

const GLSL_COMMON = `
precision highp float;
precision highp int;
precision highp sampler2DArray;
precision highp sampler2DShadow;
layout(std140) uniform Frame {
  mat4 uViewProj;
  mat4 uShadowMat0;
  mat4 uShadowMat1;
  vec4 uCam;      // eye, time
  vec4 uSun;      // direction to sun, fog density
  vec4 uSunCol;   // colour, exposure
  vec4 uAmbSky;   // sky ambient, PCF radius
  vec4 uAmbGnd;   // ground bounce, unused
};
`;

const GLSL_SKY = `
vec3 skyGradient(vec3 d) {
  float h = clamp(d.y, 0.0, 1.0);
  vec3 c = mix(vec3(0.86, 0.71, 0.57), vec3(0.40, 0.58, 0.86), smoothstep(0.0, 0.24, h));
  c = mix(c, vec3(0.10, 0.23, 0.58), smoothstep(0.14, 0.85, h));
  float s = max(dot(d, uSun.xyz), 0.0);
  c += vec3(1.0, 0.56, 0.22) * pow(s, 5.0) * 0.42 * (1.0 - h * 0.7);
  c += vec3(1.0, 0.78, 0.48) * pow(s, 40.0) * 0.55;
  return c;
}
// What a reflection sees: sky above, buildings at eye level, street below.
vec3 envColor(vec3 r) {
  vec3 sky = skyGradient(normalize(vec3(r.x, max(r.y, 0.0), r.z)));
  vec3 street = vec3(0.13, 0.11, 0.095);
  vec3 below = mix(sky * 0.52, street, clamp(-r.y * 5.0, 0.0, 1.0));
  return mix(below, sky, smoothstep(-0.02, 0.3, r.y));
}
`;

const GLSL_LIGHT = `
uniform sampler2DShadow uShadow0;
uniform sampler2DShadow uShadow1;
float pcf(sampler2DShadow map, vec3 q) {
  vec2 t = 1.0 / vec2(textureSize(map, 0));
  if (uAmbSky.w < 0.5) return texture(map, q);
  float s = 0.0;
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      s += texture(map, vec3(q.xy + vec2(x, y) * t * 1.15, q.z));
  return s / 9.0;
}
float shadowFactor(vec3 wp, vec3 n) {
  vec3 q = (uShadowMat0 * vec4(wp + n * 0.05, 1.0)).xyz * 0.5 + 0.5;
  if (all(greaterThan(q.xy, vec2(0.02))) && all(lessThan(q.xy, vec2(0.98))) && q.z < 1.0)
    return pcf(uShadow0, vec3(q.xy, q.z - 0.0006));
  q = (uShadowMat1 * vec4(wp + n * 0.3, 1.0)).xyz * 0.5 + 0.5;
  if (all(greaterThan(q.xy, vec2(0.0))) && all(lessThan(q.xy, vec2(1.0))) && q.z < 1.0)
    return pcf(uShadow1, vec3(q.xy, q.z - 0.0012));
  return 1.0;
}
vec3 applyFog(vec3 col, vec3 wp) {
  vec3 ray = wp - uCam.xyz;
  float d = length(ray);
  vec3 dir = ray / max(d, 0.001);
  float k = 0.01;
  float yr = dir.y * d * k;
  float hf = abs(yr) > 0.001 ? (1.0 - exp(-yr)) / yr : 1.0;
  float optical = uSun.w * max(d - 25.0, 0.0) * exp(-max(uCam.y, 0.0) * k) * hf;
  vec3 haze = skyGradient(normalize(vec3(dir.x, 0.04, dir.z))) * 0.95;
  return mix(col, haze, clamp(1.0 - exp(-optical), 0.0, 0.92));
}
`;

const SCENE_VS = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec3 aColor;
layout(location = 4) in float aLayer;
layout(location = 5) in float aExtra;
layout(location = 6) in vec4 iR0;
layout(location = 7) in vec4 iR1;
layout(location = 8) in vec4 iR2;
layout(location = 9) in vec4 iTint;
uniform float uWalk;
#ifdef DEPTH
uniform mat4 uLightVP;
#endif
out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUV;
flat out float vLayer;
out float vExtra;

void main() {
  vec3 p = aPos, n = aNormal, color = aColor;
  float extra = aExtra;
  bool paint = false;
  if (uWalk > 0.5) {
    // Pedestrians: extra = limb id (1,2 legs, 3,4 arms), +10 when tinted.
    paint = extra > 9.5;
    float limb = paint ? extra - 10.0 : extra;
    if (limb > 0.5) {
      float side = (limb < 1.5 || limb > 3.5) ? 1.0 : -1.0;
      float ang = sin(iTint.w) * 0.6 * side;
      float pivot = limb < 2.5 ? 0.9 : 1.42;
      float c = cos(ang), s = sin(ang), ry = p.y - pivot;
      p = vec3(p.x, pivot + ry * c - p.z * s, ry * s + p.z * c);
      n = vec3(n.x, n.y * c - n.z * s, n.y * s + n.z * c);
    }
    extra = 0.0;
  }
#ifndef FOLIAGE
  // -2: tinted lamp lens that glows by tint alpha. -1: tinted paint.
  // Red emissive parts are brake lamps and brighten with tint alpha.
  if (extra < -1.5) { paint = true; extra = iTint.a * 5.0; }
  else if (extra < -0.5) { paint = true; extra = 0.0; }
  else if (extra > 0.0 && color.g < 0.2) extra *= 1.0 + iTint.a * 3.0;
#endif
  if (paint) color *= iTint.rgb;
  vec4 h = vec4(p, 1.0);
  vec3 w = vec3(dot(iR0, h), dot(iR1, h), dot(iR2, h));
#ifdef FOLIAGE
  color *= iTint.rgb;
  float ph = w.x * 0.21 + w.z * 0.17 + uCam.w * 1.3;
  w.x += (sin(ph) * 0.13 + sin(ph * 2.7 + w.y * 1.3) * 0.045) * extra;
  w.z += cos(ph * 0.8) * 0.09 * extra;
  w.y += sin(uCam.w * 3.3 + w.x * 1.7 + w.z * 2.3) * 0.04 * extra;
#endif
  vWorld = w;
  vNormal = vec3(dot(iR0.xyz, n), dot(iR1.xyz, n), dot(iR2.xyz, n));
  vColor = color;
  vUV = aUV;
  vLayer = aLayer;
  vExtra = extra;
#ifdef DEPTH
  gl_Position = uLightVP * vec4(w, 1.0);
#else
  gl_Position = uViewProj * vec4(w, 1.0);
#endif
}
`;

const GLSL_SEETHRU = `
#ifdef SEETHRU
uniform vec4 uFocus;   // point to keep visible, hole radius (0 = off)
void seeThrough() {
  if (uFocus.w <= 0.0) return;
  vec3 axis = uFocus.xyz - uCam.xyz;
  float len = length(axis);
  axis /= max(len, 0.001);
  vec3 rel = vWorld - uCam.xyz;
  float along = dot(rel, axis);
  if (along > len - 2.6) return;
  // A cone from the eye to the car keeps the hole the same size on screen.
  float radius = max(uFocus.w * along / len, 0.05);
  float keep = smoothstep(0.8, 1.35, length(rel - axis * along) / radius);
  keep = min(keep, smoothstep(1.0, 2.4, length(rel)));
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (dither > mix(0.16, 1.0, keep)) discard;
}
#endif
`;

const SCENE_FS = `
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUV;
flat in float vLayer;
in float vExtra;
uniform sampler2DArray uTex;
uniform vec4 uMat[24];
out vec4 frag;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main() {
#ifdef SEETHRU
  seeThrough();
#endif
  int layer = int(vLayer + 0.5);
  vec4 m = uMat[layer];
  vec4 tex = texture(uTex, vec3(vUV, vLayer));
  vec3 albedo = tex.rgb * pow(max(vColor, 0.0), vec3(2.2));
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCam.xyz - vWorld);
  vec3 Ld = uSun.xyz;

  // Large-scale variation so tiled surfaces do not look repeated.
  if (layer == 1 || layer == 3 || layer == 18) {
    float n = noise(vWorld.xz * 0.11) * 0.6 + noise(vWorld.xz * 0.031) * 0.4;
    albedo *= 0.78 + n * 0.44;
  }
  vec3 envTint = vec3(1.0);
  if (m.w > 3.5) {
    float t = uCam.w;
    float amp = 0.4 / (1.0 + length(uCam.xyz - vWorld) * 0.006);
    N = normalize(vec3((noise(vWorld.xz * 0.12 + t * 0.35) - 0.5) * amp, 1.0,
                       (noise(vWorld.xz * 0.19 - t * 0.28) - 0.5) * amp));
    albedo = vec3(0.012, 0.07, 0.1);
    envTint = vec3(0.38, 0.6, 0.76);
  }

  float sh = shadowFactor(vWorld, N);
  float ndl = max(dot(N, Ld), 0.0);
  vec3 amb = mix(uAmbGnd.rgb, uAmbSky.rgb, N.y * 0.5 + 0.5);
  amb *= mix(0.62, 1.0, clamp(vWorld.y * 0.45 + max(N.y, 0.0), 0.0, 1.0));
  vec3 col = albedo * (amb + uSunCol.rgb * ndl * sh);

  vec3 H = normalize(V + Ld);
  col += uSunCol.rgb * sh * step(0.001, ndl) * m.x * pow(max(dot(N, H), 0.0), m.y) * 0.5;

  if (m.z > 0.0) {
    vec3 R = reflect(-V, N);
    float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
    float mask = 1.0;
    if (m.w > 0.5 && m.w < 1.5) mask = smoothstep(0.2, 0.03, dot(tex.rgb, vec3(0.299, 0.587, 0.114)));
    col = mix(col, envColor(R) * envTint, clamp(m.z * (fres + 0.22) * mask, 0.0, 1.0));
    col += uSunCol.rgb * sh * pow(max(dot(R, Ld), 0.0), 600.0) * 5.0 * m.z * mask;
  }

  col += albedo * max(vExtra, 0.0);
  frag = vec4(applyFog(col, vWorld), 1.0);
}
`;

const FOLIAGE_FS = `
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUV;
flat in float vLayer;
in float vExtra;
uniform sampler2DArray uFol;
uniform float uCoverage;
out vec4 frag;

void main() {
  vec4 t = texture(uFol, vec3(vUV, vLayer));
#ifdef SEETHRU
  seeThrough();
#endif
  float a = t.a;
  if (uCoverage > 0.5) {
    a = clamp((a - 0.45) / max(fwidth(a), 0.001) + 0.5, 0.0, 1.0);
    if (a < 0.02) discard;
  } else {
    if (a < 0.45) discard;
    a = 1.0;
  }
  vec3 albedo = pow(clamp(t.rgb / max(t.a, 0.004), 0.0, 1.0), vec3(2.2)) * pow(max(vColor, 0.0), vec3(2.2));
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCam.xyz - vWorld);
  vec3 Ld = uSun.xyz;
  float sh = shadowFactor(vWorld + Ld * 0.6, N);
  float wrap = clamp(dot(N, Ld) * 0.65 + 0.35, 0.0, 1.0);
  vec3 amb = mix(uAmbGnd.rgb, uAmbSky.rgb, N.y * 0.5 + 0.5);
  vec3 col = albedo * (amb * 1.15 + uSunCol.rgb * wrap * sh * 0.95);
  // Sunlight shining through leaves.
  float back = pow(max(dot(-V, Ld), 0.0), 3.0);
  col += albedo * vec3(1.25, 1.05, 0.35) * uSunCol.rgb * back * 0.55 * (0.35 + 0.65 * sh);
  frag = vec4(applyFog(col, vWorld), a);
}
`;

const DEPTH_FS = `
void main() {}
`;

const DEPTH_FOLIAGE_FS = `
in vec2 vUV;
flat in float vLayer;
uniform sampler2DArray uFol;
void main() { if (texture(uFol, vec3(vUV, vLayer)).a < 0.4) discard; }
`;

const FULLSCREEN_VS = `
out vec2 vUV;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vUV = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const SKY_VS = `
uniform vec3 uFwd, uRight, uUp;
out vec3 vDir;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vDir = uFwd + uRight * p.x + uUp * p.y;
  gl_Position = vec4(p, 0.99999, 1.0);
}
`;

const SKY_FS = `
in vec3 vDir;
out vec4 frag;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  vec3 col = skyGradient(d);
  float s = max(dot(d, uSun.xyz), 0.0);
  if (d.y > 0.0) {
    vec2 p = d.xz / (d.y + 0.16) + vec2(uCam.w * 0.004, 0.0);
    // Wispy cirrus: noise stretched along one axis and domain-warped.
    float warp = fbm(p * 1.3);
    float streak = fbm(vec2(p.x * 0.7 + warp * 1.4, p.y * 3.2 + warp * 2.0));
    float puff = fbm(p * 0.9 + 4.7);
    float cover = smoothstep(0.52, 0.86, streak) * 0.85 + smoothstep(0.58, 0.82, puff) * 0.45;
    vec3 cloud = mix(vec3(0.93, 0.88, 0.86), vec3(1.55, 1.08, 0.68), pow(s, 3.0));
    col = mix(col, cloud, clamp(cover, 0.0, 0.9) * smoothstep(0.015, 0.14, d.y));
  }
  col += vec3(28.0, 19.0, 10.0) * smoothstep(0.99955, 0.99975, s);
  frag = vec4(col, 1.0);
}
`;

const MARKER_VS = `
layout(location = 0) in vec3 aPos;
uniform vec4 uPos;     // centre, radius
uniform float uHeight;
out vec3 vLocal;
void main() {
  vLocal = aPos;
  gl_Position = uViewProj * vec4(uPos.xyz + aPos * vec3(uPos.w, uHeight, uPos.w), 1.0);
}
`;

const MARKER_FS = `
in vec3 vLocal;
uniform vec3 uColor;
out vec4 frag;
void main() {
  float h = vLocal.y;
  float a = pow(1.0 - h, 1.7) * 0.42 + step(h, 0.05) * 0.45;
  a *= 0.85 + 0.15 * sin(uCam.w * 4.0 - h * 14.0);
  frag = vec4(uColor, a);
}
`;

const BLOOM_DOWN_FS = `
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uThreshold;
out vec4 frag;
void main() {
  vec3 c = (texture(uSrc, vUV + uTexel * vec2(-1, -1)).rgb + texture(uSrc, vUV + uTexel * vec2(1, -1)).rgb +
            texture(uSrc, vUV + uTexel * vec2(-1, 1)).rgb + texture(uSrc, vUV + uTexel * vec2(1, 1)).rgb) * 0.25;
  if (uThreshold > 0.0) {
    float br = max(c.r, max(c.g, c.b));
    float knee = clamp(br - uThreshold + 0.5, 0.0, 1.0);
    c *= max(knee * knee * 0.5, br - uThreshold) / max(br, 1e-4);
    c = min(c, vec3(12.0));
  }
  frag = vec4(c, 1.0);
}
`;

const BLOOM_UP_FS = `
in vec2 vUV;
uniform sampler2D uSrc;
uniform vec2 uTexel;
out vec4 frag;
void main() {
  vec3 c = texture(uSrc, vUV).rgb * 4.0;
  c += (texture(uSrc, vUV + vec2(uTexel.x, 0)).rgb + texture(uSrc, vUV - vec2(uTexel.x, 0)).rgb +
        texture(uSrc, vUV + vec2(0, uTexel.y)).rgb + texture(uSrc, vUV - vec2(0, uTexel.y)).rgb) * 2.0;
  c += texture(uSrc, vUV + uTexel).rgb + texture(uSrc, vUV - uTexel).rgb +
       texture(uSrc, vUV + vec2(uTexel.x, -uTexel.y)).rgb + texture(uSrc, vUV + vec2(-uTexel.x, uTexel.y)).rgb;
  frag = vec4(c / 16.0, 1.0);
}
`;

const COMPOSITE_FS = `
in vec2 vUV;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomStrength;
uniform float uBlur;
uniform float uDim;
out vec4 frag;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 col = texture(uScene, vUV).rgb;
  if (uBlur > 0.001) {
    // Speed blur: short streaks towards the edges, jittered to hide banding.
    vec2 d = vUV - vec2(0.5, 0.46);
    float w = smoothstep(0.2, 0.7, length(d)) * uBlur * 0.09;
    float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    for (int i = 0; i < 7; i++) col += texture(uScene, vUV - d * w * (float(i) + j) / 7.0).rgb;
    col /= 8.0;
  }
  col += texture(uBloom, vUV).rgb * uBloomStrength;
  col = aces(col * uSunCol.w);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(lum), col, 1.1), 0.0);
  col *= mix(vec3(0.95, 0.99, 1.06), vec3(1.05, 1.0, 0.94), smoothstep(0.08, 0.75, lum));
  vec2 q = vUV - 0.5;
  col *= 1.0 - 0.3 * smoothstep(0.38, 0.86, length(q * vec2(1.05, 1.0)));
  col = pow(col, vec3(1.0 / 2.2)) * uDim;
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  frag = vec4(col, 1.0);
}
`;

class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('no webgl2');
    this.gl = gl;
    this.canvas = canvas;
    this.hdr = !!gl.getExtension('EXT_color_buffer_float');
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.quality = QUALITY.high;
    this.autoScale = 1;
    this.sun = vnorm([-0.38, 0.55, 0.74]);
    this.proj = M4.create();
    this.view = M4.create();
    this.viewProj = M4.create();
    this.shadow = [M4.create(), M4.create()];
    this.frameData = new Float32Array(68);
    this.stats = { draws: 0 };

    const src = (defs, body, stage) =>
      '#version 300 es\n' + defs + GLSL_COMMON + (stage === 'fs' || defs.includes('SKY') ? GLSL_SKY : '') + body;
    const lit = body => '#version 300 es\n' + GLSL_COMMON + GLSL_SKY + GLSL_LIGHT + body;
    // The see-through variants need vWorld, so splice the helper in after the inputs.
    const thru = body => lit(body.replace('out vec4 frag;', 'out vec4 frag;' + GLSL_SEETHRU)).replace('\n', '\n#define SEETHRU\n');
    this.prog = {
      scene: this.program(src('', SCENE_VS), lit(SCENE_FS)),
      foliage: this.program(src('#define FOLIAGE\n', SCENE_VS), lit(FOLIAGE_FS)),
      sceneThru: this.program(src('', SCENE_VS), thru(SCENE_FS)),
      foliageThru: this.program(src('#define FOLIAGE\n', SCENE_VS), thru(FOLIAGE_FS)),
      depth: this.program(src('#define DEPTH\n', SCENE_VS), src('', DEPTH_FS)),
      depthFoliage: this.program(src('#define DEPTH\n#define FOLIAGE\n', SCENE_VS), src('', DEPTH_FOLIAGE_FS)),
      sky: this.program(src('', SKY_VS), src('', SKY_FS, 'fs')),
      marker: this.program(src('', MARKER_VS), src('', MARKER_FS)),
      down: this.program(src('', FULLSCREEN_VS), src('', BLOOM_DOWN_FS)),
      up: this.program(src('', FULLSCREEN_VS), src('', BLOOM_UP_FS)),
      composite: this.program(src('', FULLSCREEN_VS), src('', COMPOSITE_FS)),
    };

    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, this.frameData.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);

    // Meshes without instance buffers read these constant identity rows.
    this.resetConstantAttribs();
    this.emptyVao = gl.createVertexArray();
    this.markerMesh = this.makeMarkerMesh(40);

    const matData = new Float32Array(WORLD_LAYERS.length * 4);
    WORLD_LAYERS.forEach((n, i) => matData.set(SURFACE[n], i * 4));
    for (const prog of [this.prog.scene, this.prog.sceneThru]) {
      gl.useProgram(prog.p);
      gl.uniform4fv(prog.u('uMat[0]'), matData);
    }
  }

  program(vs, fs) {
    const gl = this.gl;
    const compile = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const block = gl.getUniformBlockIndex(p, 'Frame');
    if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, block, 0);
    const cache = new Map();
    const u = name => {
      if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name));
      return cache.get(name);
    };
    gl.useProgram(p);
    for (const [name, unit] of [['uTex', 0], ['uFol', 1], ['uShadow0', 2], ['uShadow1', 3], ['uScene', 4], ['uBloom', 5], ['uSrc', 6]]) {
      if (u(name)) gl.uniform1i(u(name), unit);
    }
    return { p, u };
  }

  resetConstantAttribs() {
    const gl = this.gl;
    gl.vertexAttrib4f(6, 1, 0, 0, 0);
    gl.vertexAttrib4f(7, 0, 1, 0, 0);
    gl.vertexAttrib4f(8, 0, 0, 1, 0);
    gl.vertexAttrib4f(9, 1, 1, 1, 0);
  }

  // ------------------------------------------------------------------ assets
  async loadTextures(onProgress) {
    const gl = this.gl;
    const rnd = makeRng(99);
    const images = {};
    const names = Object.keys(window.TEXTURE_DATA);
    let done = 0;
    await Promise.all(names.map(async name => {
      const img = new Image();
      img.src = window.TEXTURE_DATA[name];
      await img.decode();
      images[name] = img;
      onProgress(++done / (names.length + 1));
    }));

    const drawn = {
      storefront: CanvasTex.storefront(rnd), facadeModern: CanvasTex.facadeModern(rnd),
      roofGravel: CanvasTex.roofGravel(rnd), roofTile: CanvasTex.roofTile(rnd), awning: CanvasTex.awning(),
      signs: CanvasTex.signs(), carDecals: CanvasTex.carDecals(), billboards: CanvasTex.billboards(),
      sand: CanvasTex.sand(rnd), stucco: CanvasTex.stucco(rnd),
    };
    const size = 512;
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = size;
    const g = tmp.getContext('2d');
    this.worldTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.worldTex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 10, gl.SRGB8_ALPHA8, size, size, WORLD_LAYERS.length);
    WORLD_LAYERS.forEach((name, i) => {
      let source = drawn[name];
      if (!source) {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, size, size);
        if (images[name]) g.drawImage(images[name], 0, 0, size, size);
        source = tmp;
      }
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, source);
    });
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    this.filtering(gl.TEXTURE_2D_ARRAY, gl.REPEAT, 8);

    this.foliageTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.foliageTex);
    const fs = 1024, levels = 11;
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, fs, fs, FOLIAGE_LAYERS.length);
    FOLIAGE_LAYERS.forEach((name, i) => this.uploadCutout(images[name], i, fs, levels));
    this.filtering(gl.TEXTURE_2D_ARRAY, gl.CLAMP_TO_EDGE, 4);
    onProgress(1);
  }

  filtering(target, wrap, aniso) {
    const gl = this.gl;
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
    if (this.aniso) gl.texParameterf(target, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
  }

  // Premultiplied mip chain that keeps the same leaf coverage at every level,
  // so distant crowns do not thin out and vanish.
  uploadCutout(img, layer, size, levels) {
    const gl = this.gl;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, size, size);
    let px = g.getImageData(0, 0, size, size).data;
    let cur = new Uint8Array(px.length);
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3] / 255;
      cur[i] = px[i] * a;
      cur[i + 1] = px[i + 1] * a;
      cur[i + 2] = px[i + 2] * a;
      cur[i + 3] = px[i + 3];
    }
    const coverage = (data, scale) => {
      let n = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] * scale >= 115) n++;
      return n / (data.length / 4);
    };
    const target = coverage(cur, 1);
    let w = size;
    for (let level = 0; level < levels; level++) {
      let upload = cur;
      if (level > 0) {
        let lo = 0.5, hi = 4;
        for (let it = 0; it < 12; it++) {
          const mid = (lo + hi) / 2;
          if (coverage(cur, mid) < target) lo = mid; else hi = mid;
        }
        const s = (lo + hi) / 2;
        upload = new Uint8Array(cur.length);
        for (let i = 0; i < cur.length; i += 4) {
          const a = Math.min(255, cur[i + 3] * s);
          const k = cur[i + 3] ? a / cur[i + 3] : 0;
          upload[i] = Math.min(a, cur[i] * k);
          upload[i + 1] = Math.min(a, cur[i + 1] * k);
          upload[i + 2] = Math.min(a, cur[i + 2] * k);
          upload[i + 3] = a;
        }
      }
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, layer, w, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, upload);
      if (w === 1) break;
      const half = w / 2, next = new Uint8Array(half * half * 4);
      for (let y = 0; y < half; y++) {
        for (let x = 0; x < half; x++) {
          const a = (y * 2 * w + x * 2) * 4, b = a + 4, d = a + w * 4, e = d + 4;
          const o = (y * half + x) * 4;
          for (let k = 0; k < 4; k++) next[o + k] = (cur[a + k] + cur[b + k] + cur[d + k] + cur[e + k] + 2) >> 2;
        }
      }
      cur = next;
      w = half;
    }
  }

  // ------------------------------------------------------------------ meshes
  // Static or instanced vertex array from a Mesh builder.
  upload(mesh, instanceCapacity) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.v), gl.STATIC_DRAW);
    const S = STRIDE * 4;
    [[0, 3, 0], [1, 3, 3], [2, 2, 6], [3, 3, 8], [4, 1, 11], [5, 1, 12]].forEach(([loc, n, off]) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, S, off * 4);
    });
    const out = { vao, count: mesh.count, buf };
    if (instanceCapacity) {
      out.inst = gl.createBuffer();
      out.capacity = instanceCapacity;
      gl.bindBuffer(gl.ARRAY_BUFFER, out.inst);
      gl.bufferData(gl.ARRAY_BUFFER, instanceCapacity * 64, gl.DYNAMIC_DRAW);
      for (let i = 0; i < 4; i++) {
        gl.enableVertexAttribArray(6 + i);
        gl.vertexAttribPointer(6 + i, 4, gl.FLOAT, false, 64, i * 16);
        gl.vertexAttribDivisor(6 + i, 1);
      }
    }
    gl.bindVertexArray(null);
    return out;
  }

  makeMarkerMesh(sides) {
    const gl = this.gl, v = [];
    for (let k = 0; k < sides; k++) {
      const a = k / sides * TAU, b = (k + 1) / sides * TAU;
      const p = [Math.cos(a), 0, Math.sin(a)], q = [Math.cos(b), 0, Math.sin(b)];
      v.push(...p, ...q, q[0], 1, q[2], ...p, q[0], 1, q[2], p[0], 1, p[2]);
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
    return { vao, count: v.length / 3 };
  }

  // ----------------------------------------------------------------- targets
  setQuality(q) {
    this.quality = QUALITY[q] || QUALITY.high;
    this.targetsKey = '';
    this.makeShadows(this.quality.shadow);
  }

  makeShadows(size) {
    const gl = this.gl;
    if (this.shadowMaps) this.shadowMaps.forEach(s => { gl.deleteTexture(s.tex); gl.deleteFramebuffer(s.fb); });
    this.shadowSize = size;
    this.shadowMaps = [0, 1].map(i => {
      const tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE2 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      return { tex, fb };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  resize() {
    const gl = this.gl, c = this.canvas, q = this.quality;
    const dpr = Math.min(window.devicePixelRatio || 1, q.maxDpr) * q.scale * this.autoScale;
    const w = Math.max(2, Math.floor(c.clientWidth * dpr)), h = Math.max(2, Math.floor(c.clientHeight * dpr));
    const key = `${w}x${h}x${q.samples}`;
    if (key === this.targetsKey) return;
    this.targetsKey = key;
    c.width = w;
    c.height = h;
    this.width = w;
    this.height = h;
    const t = this.targets;
    if (t) {
      t.textures.forEach(x => gl.deleteTexture(x));
      t.buffers.forEach(x => gl.deleteRenderbuffer(x));
      t.fbs.forEach(x => gl.deleteFramebuffer(x));
    }
    const textures = [], buffers = [], fbs = [];
    const fmt = this.hdr ? gl.RGBA16F : gl.RGBA8;
    const tex = (tw, th) => {
      const x = gl.createTexture();
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, x);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, tw, th);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      textures.push(x);
      return x;
    };
    const fb = () => {
      const x = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, x);
      fbs.push(x);
      return x;
    };
    const rb = (format, samples) => {
      const x = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, x);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      buffers.push(x);
      return x;
    };
    const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, fmt, gl.SAMPLES);
    const samples = Math.min(q.samples, supported.length ? supported[0] : 0);
    const sceneTex = tex(w, h);
    const resolve = fb();
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0);
    const scene = fb();
    if (samples > 0) {
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb(fmt, samples));
    } else {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneTex, 0);
    }
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb(gl.DEPTH_COMPONENT24, samples));
    const bloom = [];
    let bw = w, bh = h;
    for (let i = 0; i < 5; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      const x = tex(bw, bh), f = fb();
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0);
      bloom.push({ tex: x, fb: f, w: bw, h: bh });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.targets = { textures, buffers, fbs, sceneTex, resolve, scene, bloom, samples };
  }

  // ------------------------------------------------------------------- frame
  shadowMatrix(out, focus, radius) {
    const sun = this.sun;
    const right = vnorm(vcross([0, 1, 0], sun)), up = vcross(sun, right);
    const texel = 2 * radius / this.shadowSize;
    const r = vdot(focus, right), u = vdot(focus, up);
    const snapped = vadd(focus, vadd(vmul(right, Math.floor(r / texel) * texel - r), vmul(up, Math.floor(u / texel) * texel - u)));
    const view = M4.lookAt(M4.create(), vadd(snapped, vmul(sun, 260)), snapped, [0, 1, 0]);
    const proj = M4.ortho(M4.create(), -radius, radius, -radius, radius, 20, 520);
    return M4.mul(out, proj, view);
  }

  // Collects the visible instances of a batch into its per-LOD buffers.
  gather(batch, planes, cam, maxDist, lodDist, lodBias) {
    const levels = batch.levels;
    for (const lv of levels) lv.n = 0;
    const limit = maxDist * maxDist;
    for (const inst of batch.instances) {
      if (inst.hidden) continue;
      const dx = inst.x - cam[0], dz = inst.z - cam[2], d2 = dx * dx + dz * dz;
      if (d2 > limit) continue;
      if (!sphereVisible(planes, inst.x, inst.y + inst.cy, inst.z, inst.r)) continue;
      let li = 0;
      while (li < levels.length - 1 && d2 > (lodDist * (li + lodBias)) * (lodDist * (li + lodBias))) li++;
      if (lodBias === 0 && levels.length > 1) li = levels.length - 1;
      const lv = levels[li];
      if (lv.n < lv.mesh.capacity) lv.data.set(inst.data, 16 * lv.n++);
    }
  }

  drawBatch(batch) {
    const gl = this.gl;
    for (const lv of batch.levels) {
      if (!lv.n || !lv.mesh.count) continue;
      gl.bindVertexArray(lv.mesh.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, lv.mesh.inst);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, lv.data, 0, lv.n * 16);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, lv.mesh.count, lv.n);
      this.stats.draws++;
    }
  }

  drawStatic(mesh) {
    if (!mesh || !mesh.count) return;
    this.gl.bindVertexArray(mesh.vao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, mesh.count);
    this.stats.draws++;
  }

  geometryPass(scene, planes, cam, depth, cascade) {
    const gl = this.gl, q = this.quality;
    const prog = depth ? this.prog.depth : this.prog.scene;
    const shadowRange = cascade === 0 ? 70 : 260;
    gl.useProgram(prog.p);
    gl.uniform1f(prog.u('uWalk'), 0);
    if (depth) gl.uniformMatrix4fv(prog.u('uLightVP'), false, this.shadow[cascade]);
    const chunks = scene.chunks.filter(c => boxVisible(planes, c.min, c.max));
    for (const c of chunks) this.drawStatic(c.opaque);
    if (!depth) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-2, -6);
      for (const c of chunks) this.drawStatic(c.decals);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    const thru = !depth && this.focus ? this.prog.sceneThru : null;
    if (thru) {
      gl.useProgram(thru.p);
      gl.uniform4fv(thru.u('uFocus'), this.focus);
    }
    let current = null;
    for (const b of scene.batches) {
      if (b.foliage || (depth && b.noShadow)) continue;
      const dist = depth ? shadowRange : (b.drawDist || q.propDist);
      this.gather(b, planes, cam, dist, q.lod * (b.lodScale || 1), cascade === 1 ? 0 : 1);
      const use = thru && !b.solid ? thru : prog;
      if (use !== current) gl.useProgram((current = use).p);
      gl.uniform1f(use.u('uWalk'), b.walk ? 1 : 0);
      this.drawBatch(b);
      gl.uniform1f(use.u('uWalk'), 0);
    }

    const fol = depth ? this.prog.depthFoliage : this.prog.foliage;
    gl.useProgram(fol.p);
    if (depth) gl.uniformMatrix4fv(fol.u('uLightVP'), false, this.shadow[cascade]);
    else {
      const a2c = this.targets.samples > 0;
      gl.uniform1f(fol.u('uCoverage'), a2c ? 1 : 0);
      if (a2c) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    }
    gl.disable(gl.CULL_FACE);
    for (const c of chunks) this.drawStatic(c.foliage);
    if (thru) {
      const see = this.prog.foliageThru;
      gl.useProgram(see.p);
      gl.uniform4fv(see.u('uFocus'), this.focus);
      gl.uniform1f(see.u('uCoverage'), this.targets.samples > 0 ? 1 : 0);
    }
    for (const b of scene.batches) {
      if (!b.foliage) continue;
      const dist = depth ? shadowRange : (b.drawDist || 900);
      this.gather(b, planes, cam, dist, q.lod * (b.lodScale || 1), cascade === 1 ? 0 : 1);
      this.drawBatch(b);
    }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.enable(gl.CULL_FACE);
  }

  // camera: { eye, target, fov, focus? }; view: { time, blur, dim }
  // focus is a point that trees, poles and vehicles must not hide.
  render(scene, camera, view) {
    const gl = this.gl;
    this.resize();
    this.stats.draws = 0;
    const eye = camera.eye, aspect = this.width / this.height;
    this.focus = camera.focus ? [...camera.focus, 2.0] : null;
    M4.perspective(this.proj, camera.fov, aspect, 0.35, 3200);
    M4.lookAt(this.view, eye, camera.target, [0, 1, 0]);
    M4.mul(this.viewProj, this.proj, this.view);
    const fwd = vnorm(vsub(camera.target, eye));
    const flat = vnorm([fwd[0], 0, fwd[2]]);
    this.shadowMatrix(this.shadow[0], [eye[0] + flat[0] * 20, 0, eye[2] + flat[2] * 20], 30);
    this.shadowMatrix(this.shadow[1], [eye[0] + flat[0] * 85, 0, eye[2] + flat[2] * 85], 150);

    const d = this.frameData;
    d.set(this.viewProj, 0);
    d.set(this.shadow[0], 16);
    d.set(this.shadow[1], 32);
    d.set([eye[0], eye[1], eye[2], view.time], 48);
    d.set([this.sun[0], this.sun[1], this.sun[2], 0.00088], 52);
    d.set([3.6, 2.7, 1.75, 0.76], 56);
    d.set([0.66, 0.66, 0.78, this.quality.pcf], 60);
    d.set([0.56, 0.45, 0.33, 0], 64);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, d);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);

    // Shadow cascades. Unbind their textures to avoid a feedback loop.
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    for (let i = 0; i < 2; i++) {
      gl.activeTexture(gl.TEXTURE2 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    for (let i = 0; i < 2; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowMaps[i].fb);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.CULL_FACE);
      this.geometryPass(scene, frustumPlanes(this.shadow[i]), eye, true, i);
      gl.enable(gl.POLYGON_OFFSET_FILL);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.CULL_FACE);
    for (let i = 0; i < 2; i++) {
      gl.activeTexture(gl.TEXTURE2 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.shadowMaps[i].tex);
    }

    // Main pass.
    const t = this.targets;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.scene);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0.6, 0.6, 0.65, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.geometryPass(scene, frustumPlanes(this.viewProj), eye, false, -1);

    // Sky fills whatever is still empty.
    const half = Math.tan(camera.fov / 2);
    const right = vnorm(vcross(fwd, [0, 1, 0])), up = vcross(right, fwd);
    const sky = this.prog.sky;
    gl.useProgram(sky.p);
    gl.uniform3fv(sky.u('uFwd'), fwd);
    gl.uniform3fv(sky.u('uRight'), vmul(right, half * aspect));
    gl.uniform3fv(sky.u('uUp'), vmul(up, half));
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Mission markers.
    const mk = this.prog.marker;
    gl.useProgram(mk.p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.bindVertexArray(this.markerMesh.vao);
    for (const m of scene.markers) {
      gl.uniform4f(mk.u('uPos'), m.x, m.y, m.z, m.r);
      gl.uniform1f(mk.u('uHeight'), m.h);
      gl.uniform3fv(mk.u('uColor'), m.color);
      gl.drawArrays(gl.TRIANGLES, 0, this.markerMesh.count);
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);

    // Resolve, bloom, tone map.
    if (t.samples > 0) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.scene);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.resolve);
      gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.emptyVao);
    const bloom = t.bloom;
    if (this.quality.bloom) {
      const down = this.prog.down;
      gl.useProgram(down.p);
      let src = t.sceneTex, sw = this.width, sh = this.height;
      bloom.forEach((lv, i) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, lv.fb);
        gl.viewport(0, 0, lv.w, lv.h);
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, src);
        gl.uniform2f(down.u('uTexel'), 1 / sw, 1 / sh);
        gl.uniform1f(down.u('uThreshold'), i === 0 ? (this.hdr ? 1.25 : 0.9) : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        src = lv.tex;
        sw = lv.w;
        sh = lv.h;
      });
      const up2 = this.prog.up;
      gl.useProgram(up2.p);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = bloom.length - 2; i >= 0; i--) {
        const from = bloom[i + 1], to = bloom[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
        gl.viewport(0, 0, to.w, to.h);
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, from.tex);
        gl.uniform2f(up2.u('uTexel'), 1 / from.w, 1 / from.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.BLEND);
    }
    const comp = this.prog.composite;
    gl.useProgram(comp.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, t.sceneTex);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, bloom[0].tex);
    gl.uniform1f(comp.u('uBloomStrength'), this.quality.bloom ? 0.14 : 0);
    gl.uniform1f(comp.u('uBlur'), view.blur || 0);
    gl.uniform1f(comp.u('uDim'), view.dim === undefined ? 1 : view.dim);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
  }
}
