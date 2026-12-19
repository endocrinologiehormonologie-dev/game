// Sahra City Driver — GLSL ES 3.00 shader sources.

export const WORLD_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
layout(location=3) in vec2 aUV;
layout(location=4) in float aMat;
uniform mat4 uProj, uView, uModel;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUV;
out float vMat;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz;
  vNormal = mat3(uModel) * aNormal;
  vColor = aColor;
  vUV = aUV;
  vMat = aMat;
  gl_Position = uProj * uView * w;
}`;

export const WORLD_FS = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUV;
in float vMat;
uniform vec3 uSunDir;      // direction *to* the sun
uniform vec3 uSunColor;
uniform vec3 uSkyColor;    // ambient from the sky
uniform vec3 uGroundColor; // bounce from the ground
uniform vec3 uFogColor;
uniform vec3 uCamPos;
uniform vec3 uTint;
uniform float uFogDensity;
uniform float uNight;      // 0 day .. 1 night
uniform float uEmissive;
uniform float uAlpha;
uniform sampler2D uSky;
uniform float uSkyExtent;
out vec4 frag;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 col = vColor * uTint;
  float mat = vMat;

  // --- unlit / emissive surfaces (checkpoint gates, lamps, lanterns): the
  //     caller sets uEmissive > 0 to bypass lighting entirely.
  if (uEmissive > 0.001) {
    vec3 e = col * uEmissive;
    float d = length(uCamPos - vWorld);
    float f = 1.0 - exp(-pow(d * uFogDensity, 1.6));
    frag = vec4(mix(e, uFogColor, clamp(f, 0.0, 1.0)), uAlpha);
    return;
  }

  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;

  // --- material tweaks
  float spec = 0.06;
  float shin = 16.0;
  if (mat > 0.5 && mat < 1.5) {
    // MAT_WINDOW: dark reflective glass by day, scattered warm lights at night
    col = vColor * uTint;
    spec = 0.75;
    shin = 64.0;
    if (uNight > 0.05) {
      vec3 cell = floor(vWorld / vec3(2.8, 3.4, 2.8));
      float h = hash13(cell);
      float lit = step(0.52, h);
      // flicker is deliberately omitted: stable city lights look calmer
      vec3 warm = mix(vec3(1.0, 0.72, 0.32), vec3(1.0, 0.9, 0.62), fract(h * 7.13));
      col = mix(col, warm * 1.4, lit * uNight);
      if (lit > 0.5) { spec = 0.0; }
    }
  } else if (mat > 1.5 && mat < 2.5) {
    // MAT_ASPHALT: subtle grain + slight wet sheen at night
    vec2 cell = floor(vWorld.xz * 0.6);
    float grain = hash12(cell) * 0.06 - 0.03;
    col = clamp(col + grain, 0.0, 1.0) * uTint;
    spec = mix(0.04, 0.14, uNight);
    shin = mix(24.0, 60.0, uNight);
  } else if (mat > 3.5 && mat < 4.5) {
    // MAT_CARGLASS: glossy dark vehicle glass — sharp sun glint, sky tint, no night windows
    col = vColor * uTint;
    spec = 1.15;
    shin = 110.0;
    if (uNight > 0.05) { spec = mix(1.15, 0.55, uNight); }
  } else if (mat > 2.5) {
    // MAT_EMISSIVE: self-lit geometry (street lamps, taxi signs, LED lights)
    vec3 e = col * (0.82 + uNight * 2.1);
    float d = length(uCamPos - vWorld);
    float f = 1.0 - exp(-pow(d * uFogDensity, 1.6));
    frag = vec4(mix(e, uFogColor, clamp(f, 0.0, 1.0)), uAlpha);
    return;
  }

  // --- lighting: hemisphere ambient + sun diffuse + cheap specular
  float ndl = max(dot(n, uSunDir), 0.0);
  vec3 hemi = mix(uGroundColor, uSkyColor, n.y * 0.5 + 0.5);
  // baked skyline field → soft directional city shadows near ground level
  float sunShade = 1.0;
  if (uSkyExtent > 0.0 && uSunDir.y > 0.02) {
    vec2 sd = normalize(uSunDir.xz + vec2(1e-5));
    float se = uSunDir.y / max(0.05, length(uSunDir.xz)); // tan(elevation)
    float occ = 0.0;
    float fadeH = 1.0 - smoothstep(8.0, 22.0, vWorld.y);
    if (fadeH > 0.001) {
      for (int i = 1; i <= 5; i++) {
        float d = float(i) * 8.0;
        vec2 q = vWorld.xz + sd * d;
        vec2 uv = q / (2.0 * uSkyExtent) + 0.5;
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
        float h = texture(uSky, uv).r * 63.0;
        float elev = h / d;
        occ = max(occ, smoothstep(se * 0.82, se * 1.12, elev));
      }
      sunShade = mix(1.0, 0.42, occ * fadeH);
    }
  }
  vec3 lit = col * (hemi + uSunColor * ndl * 0.95 * sunShade);
  vec3 v = normalize(uCamPos - vWorld);
  vec3 h = normalize(v + uSunDir);
  lit += uSunColor * pow(max(dot(n, h), 0.0), shin) * spec;
  // rim light from the sky for silhouettes
  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  lit += uSkyColor * rim * 0.10;

  // --- distance fog (exponential, density scales with distance)
  float d = length(uCamPos - vWorld);
  float f = 1.0 - exp(-pow(d * uFogDensity, 1.6));
  // slight height fade: fog thickens near the horizon/ground
  f = clamp(f + (1.0 - smoothstep(0.0, 80.0, vWorld.y)) * 0.06, 0.0, 1.0);
  frag = vec4(mix(lit, uFogColor, f), uAlpha);
}`;

export const SKY_VS = `#version 300 es
out vec2 vNdc;
void main() {
  // full-screen triangle
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vNdc = p;
  gl_Position = vec4(p, 0.9999, 1.0);
}`;

export const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat4 uInvVP;
uniform vec3 uCamPos;
uniform vec3 uZenith, uHorizon, uSunDir, uSunColor;
uniform float uNight;
uniform float uTime;
out vec4 frag;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec4 p0 = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(p0.xyz / p0.w - uCamPos);
  if (dir.y < 0.0) dir.y = 0.0;
  dir = normalize(dir + vec3(0.0, 0.0001, 0.0));
  float t = pow(clamp(1.0 - dir.y, 0.0, 1.0), 2.6);
  vec3 col = mix(uZenith, uHorizon, t);

  // sun disc + wide glow
  float sd = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * pow(sd, 900.0) * 9.0;
  col += uSunColor * pow(sd, 24.0) * 0.35;
  col += uSunColor * pow(sd, 4.0) * 0.08;

  // stars at night (stable)
  if (uNight > 0.1) {
    vec2 sp = dir.xz / max(dir.y, 0.08) * 3.2;
    vec2 cell = floor(sp * 6.0);
    float h = hash(cell);
    float star = step(0.994, h) * smoothstep(0.0, 0.02, fract(sp.x * 6.0) - 0.5 + 0.5);
    float twinkle = 0.75 + 0.25 * sin(uTime * (2.0 + h * 9.0) + h * 40.0);
    col += vec3(0.9, 0.94, 1.0) * star * twinkle * uNight * smoothstep(0.02, 0.3, dir.y);
  }
  // moon
  vec3 moonDir = normalize(vec3(-0.45, 0.55, -0.7));
  float md = max(dot(dir, moonDir), 0.0);
  col += vec3(0.92, 0.94, 1.0) * pow(md, 1400.0) * 5.0 * uNight;
  col += vec3(0.55, 0.65, 0.95) * pow(md, 30.0) * 0.25 * uNight;

  frag = vec4(col, 1.0);
}`;

export const PARTICLE_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in float aSize;
layout(location=2) in vec4 aColor;
uniform mat4 uProj, uView;
uniform float uPixelScale;
out vec4 vColor;
void main() {
  vec4 mv = uView * vec4(aPos, 1.0);
  gl_Position = uProj * mv;
  float dist = max(1.0, -mv.z);
  gl_PointSize = clamp(aSize * uPixelScale / dist, 1.0, 220.0);
  vColor = aColor;
}`;

export const PARTICLE_FS = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 frag;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.05, d);
  frag = vec4(vColor.rgb, vColor.a * a);
}`;
