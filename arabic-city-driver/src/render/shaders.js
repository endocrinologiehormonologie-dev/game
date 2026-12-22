// Sahra City Driver — GLSL ES 3.00 shader sources.
// Pipeline: HDR forward lighting → ACES tone mapping in the shader.
// World shading is PBR-inspired: sun (with real shadow map), hemisphere sky
// ambient, split-sum-ish specular with Fresnel, and procedural materials
// keyed by the per-vertex material flag (see mesh.js).

export const WORLD_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
layout(location=3) in vec2 aUV;
layout(location=4) in float aMat;
uniform mat4 uProj, uView, uModel;
uniform mat4 uShadowMat;
out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUV;
out float vMat;
out vec4 vShadowPos;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz;
  vNormal = mat3(uModel) * aNormal;
  vColor = aColor;
  vUV = aUV;
  vMat = aMat;
  vShadowPos = uShadowMat * vec4(w.xyz, 1.0);
  gl_Position = uProj * uView * w;
}`;

// Dynamic lamp materials (13 / 14 / 15) — indicator blinkers, police light
// bars, signal faces — are handled in the world shader below: they render as
// pure self-lit colours instead of lit surfaces.

export const WORLD_FS = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUV;
in float vMat;
in vec4 vShadowPos;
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
uniform float uTime;
uniform float uExposure;
uniform sampler2D uSky;
uniform float uSkyExtent;
uniform sampler2D uShadowMap;
uniform float uShadowTexel;
uniform float uShadowStrength;
out vec4 frag;

// --- ACES filmic tone map (Narkowicz fit)
vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}


const float PI = 3.14159265;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i), b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0)), d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}


// --- shadow map: 9-tap PCF in light space
float shadowFactor(vec3 n) {
  if (uShadowStrength <= 0.001) return 1.0;
  vec3 p = vShadowPos.xyz / vShadowPos.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float bias = max(0.00035, 0.0013 * (1.0 - max(dot(n, uSunDir), 0.0)));
  float lit = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      float d = texture(uShadowMap, p.xy + vec2(float(x), float(y)) * uShadowTexel * 1.4).r;
      lit += step(p.z - bias, d);
    }
  }
  lit /= 9.0;
  return mix(1.0, lit, uShadowStrength);
}

// --- cheap skyline field occlusion (kept for distant ambient darkening)
float skylineOcc(vec3 n) {
  if (uSkyExtent <= 0.0 || uSunDir.y <= 0.02) return 1.0;
  vec2 sd = normalize(uSunDir.xz + vec2(1e-5));
  float se = uSunDir.y / max(0.05, length(uSunDir.xz));
  float occ = 0.0;
  float fadeH = 1.0 - smoothstep(8.0, 22.0, vWorld.y);
  if (fadeH > 0.001) {
    for (int i = 1; i <= 5; i++) {
      float d = float(i) * 8.0;
      vec2 q = vWorld.xz + sd * d;
      vec2 uv = q / (2.0 * uSkyExtent) + 0.5;
      if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
      float h = texture(uSky, uv).r * 63.0;
      occ = max(occ, smoothstep(se * 0.82, se * 1.12, h / d));
    }
  }
  return mix(1.0, 0.72, occ * fadeH);
}

// Warm pools of light on the ground around street lamps (matches the layout:
// streets at x/z = -360 + 80*i, lamps every 48 m offset 9.4 m, alternating sides).
float poolSum(float d, float h) {
  return exp(-d / 75.0) * exp(-h * 0.30);
}
vec3 lampPools(vec3 p) {
  vec3 sum = vec3(0.0);
  float h = max(p.y, 0.0);
  // lamps along north-south streets (offset in X)
  float i = clamp(floor((p.x + 400.0) / 80.0), 0.0, 9.0);
  float c = -360.0 + 80.0 * i;
  float k = clamp(floor((p.z + 370.0) / 48.0), 0.0, 15.0);
  for (int s = -1; s <= 1; s += 2) {
    float lx = c + float(s) * 9.4;
    for (int dk = -1; dk <= 1; dk++) {
      float kk = k + float(dk);
      if (kk < 0.0 || kk > 15.0) continue;
      float kp = mod(kk, 2.0);
      if ((s > 0 && kp < 0.5) || (s < 0 && kp > 0.5)) continue;
      float lz = -352.0 + 48.0 * kk;
      float dx = p.x - lx, dz = p.z - lz;
      sum += vec3(1.0, 0.70, 0.36) * poolSum(dx * dx + dz * dz, h);
    }
  }
  // lamps along east-west streets (offset in Z)
  float j = clamp(floor((p.z + 400.0) / 80.0), 0.0, 9.0);
  float c2 = -360.0 + 80.0 * j;
  float k2 = clamp(floor((p.x + 370.0) / 48.0), 0.0, 15.0);
  for (int s = -1; s <= 1; s += 2) {
    float lz = c2 + float(s) * 9.4;
    for (int dk = -1; dk <= 1; dk++) {
      float kk = k2 + float(dk);
      if (kk < 0.0 || kk > 15.0) continue;
      float kp = mod(kk + 1.0, 2.0);
      if ((s > 0 && kp < 0.5) || (s < 0 && kp > 0.5)) continue;
      float lx = -352.0 + 48.0 * kk;
      float dx = p.x - lx, dz = p.z - lz;
      sum += vec3(1.0, 0.70, 0.36) * poolSum(dx * dx + dz * dz, h);
    }
  }
  return sum;
}

void main() {
  vec3 col = vColor * uTint;
  float mat = vMat;
  float ao = 1.0;
  float seed = 0.0;
  bool uvMat = mat > 4.5 && mat < 11.5;
  if (uvMat) { ao = clamp(vUV.x, 0.0, 1.5); seed = vUV.y; }

  // ---------------- dynamic vehicle lamps: pure self-lit colour (vibrant, never fog-free at close range)
  if (mat > 12.5) {
    float pulse;
    if (mat > 13.5 && mat < 14.5) pulse = 0.35 + 0.65 * step(0.5, fract(uTime * 2.6));
    else if (mat > 14.5) pulse = 0.35 + 0.65 * step(0.5, fract(uTime * 2.6 + 0.5));
    else pulse = 0.55 + 0.45 * step(0.5, fract(uTime * 1.35 + seed * 0.3));
    vec3 lc = col * (mat > 13.5 ? 2.4 : 1.75) * pulse;
    float dl = length(uCamPos - vWorld);
    float fl = 1.0 - exp(-pow(dl * uFogDensity, 1.6));
    frag = vec4(aces(mix(lc, uFogColor, clamp(fl, 0.0, 1.0)) * uExposure), uAlpha);
    return;
  }

  // ---------------- unlit / emissive
  if (uEmissive > 0.001) {
    vec3 e = col * uEmissive;
    float d = length(uCamPos - vWorld);
    float f = 1.0 - exp(-pow(d * uFogDensity, 1.6));
    frag = vec4(aces(mix(e, uFogColor, clamp(f, 0.0, 1.0)) * uExposure), uAlpha);
    return;
  }
  if (mat > 2.5 && mat < 3.5) {
    float glow = 0.80 + uNight * 2.4;
    float d = length(uCamPos - vWorld);
    float f = 1.0 - exp(-pow(d * uFogDensity, 1.6));
    frag = vec4(aces(mix(col * glow, uFogColor, clamp(f, 0.0, 1.0)) * uExposure), uAlpha);
    return;
  }
  // ---------------- soft contact-shadow blob
  if (mat > 11.5) {
    vec2 q = vUV * 2.0 - 1.0;
    float r2 = dot(q, q);
    float a = smoothstep(1.0, 0.15, sqrt(r2));
    float strength = 0.62 * (1.0 - uNight * 0.55);
    vec3 under = mix(uGroundColor, uSkyColor, 0.5) * 0.35 * col;
    vec3 bc = aces(under * uExposure);
    frag = vec4(bc, a * strength * uTint.x);
    return;
  }

  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;

  // ---------------- material properties: albedo finished above, now roughness/metal/etc
  float rough = 0.88;      // 0 mirror .. 1 matte
  float metal = 0.0;
  float specScale = 1.0;
  vec3 emis = vec3(0.0);

  if (mat > 0.5 && mat < 1.5) {
    // MAT_WINDOW: building glass: dark by day, scattered warm lights at night
    rough = 0.10; specScale = 1.5;
    // fake interior depth: darker towards the top of each window, soft sky sheen
    float vg = clamp((vWorld.y - floor(vWorld.y / 3.15) * 3.15) / 3.0, 0.0, 1.0);
    col *= 0.55 + 0.55 * (1.0 - vg);
    // thin mullion + transom lines derived from world space
    float hm = abs(fract((vWorld.x + vWorld.z) * 0.80) - 0.5);
    float vm = abs(fract(vWorld.y * 0.62) - 0.5);
    float mullMask = max(smoothstep(0.462, 0.492, hm), smoothstep(0.462, 0.492, vm));
    col = mix(col, col * 0.28, mullMask);
    if (uNight > 0.05) {
      vec3 cell = floor(vWorld / vec3(2.8, 3.4, 2.8));
      float h = hash13(cell);
      float lit = step(0.55, h);
      vec3 warm = mix(vec3(1.0, 0.70, 0.32), vec3(1.0, 0.88, 0.62), fract(h * 7.13));
      emis = warm * lit * uNight * 1.15;
      if (lit > 0.5) rough = 0.6;
    }
  } else if (mat > 1.5 && mat < 2.5) {
    // MAT_ASPHALT: worn tarmac — patches, grain, tyre polish lines, slight sheen
    vec2 p = vWorld.xz;
    float patchN = fbm(p * 0.085 + seed * 13.0);
    col *= 0.86 + 0.26 * patchN;
    col += (hash12(floor(p * 3.5)) - 0.5) * 0.045;
    float fine = hash12(floor(p * 24.0));
    col *= 0.94 + 0.12 * fine;
    // subtle darker wheel-track bands (independent of lane direction)
    float tracks = smoothstep(0.55, 0.85, abs(fract(p.x * 0.031) - 0.5) * 2.0 * 0.6 + abs(fract(p.y * 0.031) - 0.5) * 0.4);
    col *= 1.0 - 0.06 * tracks;
    rough = mix(0.78, 0.34, uNight * 0.8 + 0.15 * patchN);
    specScale = 0.6;
  } else if (mat > 3.5 && mat < 4.5) {
    // MAT_CARGLASS: glossy dark vehicle glass
    rough = 0.06; specScale = 2.4;
  } else if (mat > 4.5 && mat < 5.5) {
    // MAT_PAVING: sidewalk / plaza tiles
    vec2 p = vWorld.xz;
    vec2 ts = vec2(1.1, 1.1);
    vec2 id = floor(p / ts);
    vec2 f = fract(p / ts) - 0.5;
    float grout = smoothstep(0.46, 0.50, max(abs(f.x), abs(f.y)));
    float tone = 0.90 + 0.16 * hash12(id + seed * 11.0);
    float wear = 0.9 + 0.2 * fbm(p * 0.6 + seed);
    col *= tone * wear;
    col = mix(col, col * 0.62, grout * 0.75);
    rough = 0.82;
  } else if (mat > 5.5 && mat < 6.5) {
    // MAT_STONE: plaster/stone walls — weathering streaks, dirt at the base, hairline cracks
    float streakN = fbm(vec2(vWorld.x * 0.55 + seed * 7.0, vWorld.y * 0.07));
    float streak = smoothstep(0.50, 0.76, streakN) * (0.55 + 0.45 * fbm(vec2(vWorld.z * 0.4 + seed, vWorld.y * 0.05)));
    col *= 1.0 - 0.24 * streak;
    float blotch = fbm(vWorld.xz * 0.35 + vWorld.y * 0.21 + seed * 3.0);
    col *= 0.86 + 0.28 * blotch;
    // fine plaster grain
    col *= 0.97 + 0.06 * hash12(floor(vWorld.xz * 9.0) + floor(vWorld.y * 9.0));
    float baseDirt = 1.0 - smoothstep(0.0, 2.8, vWorld.y);
    col = mix(col, col * vec3(0.70, 0.65, 0.56), baseDirt * 0.62);
    rough = 0.90;
  } else if (mat > 6.5 && mat < 7.5) {
    // MAT_SAND: dunes with wind ripples + gravel speckle
    float rip = sin(vWorld.x * 0.9 + fbm(vWorld.xz * 0.08) * 9.0 + vWorld.z * 0.35);
    col *= 0.95 + 0.06 * rip + 0.10 * (fbm(vWorld.xz * 0.6) - 0.5);
    col *= 0.97 + 0.06 * hash12(floor(vWorld.xz * 5.0));
    rough = 0.96;
  } else if (mat > 7.5 && mat < 8.5) {
    // MAT_LEAF: soft foliage — slight translucency via wrapped sun
    rough = 0.75;
    col *= 0.85 + 0.3 * fbm(vWorld.xz * 1.7 + seed);
  } else if (mat > 8.5 && mat < 9.5) {
    // MAT_METAL: painted metal
    rough = 0.42; specScale = 1.6; metal = 0.35;
  } else if (mat > 9.5 && mat < 10.5) {
    // MAT_SHOPGLASS: shopfront glass — reflections + warm interior at night
    rough = 0.08; specScale = 2.2;
    float lit = step(0.35, fract(seed * 3.7));
    emis = vec3(1.0, 0.78, 0.46) * (0.25 + 0.75 * uNight) * lit * 0.55;
    col = mix(col, vec3(0.10, 0.08, 0.06), lit * 0.4);
  } else if (mat > 10.5 && mat < 11.5) {
    // MAT_WATER: animated ripples + sky colour reflection
    float t = uTime * 0.6;
    float r1 = fbm(vWorld.xz * 1.3 + vec2(t, t * 0.6));
    float r2 = fbm(vWorld.xz * 2.7 - vec2(t * 0.8, t * 0.4));
    vec3 wn = normalize(vec3((r1 - 0.5) * 0.5, 1.0, (r2 - 0.5) * 0.5));
    n = normalize(mix(n, wn + n * 0.4, 0.75));
    col = mix(col, uSkyColor * 0.9, 0.42);
    rough = 0.04; specScale = 2.6;
  }

  // ---------------- lighting
  float shadow = shadowFactor(n);
  float skyOcc = skylineOcc(n);
  float ndl = max(dot(n, uSunDir), 0.0);
  float ndlWrap = max((dot(n, uSunDir) + 0.35) / 1.35, 0.0); // foliage wrap

  // hemisphere ambient: brighter from the sky, bounce from the ground, with AO
  float hemiT = n.y * 0.5 + 0.5;
  vec3 ambient = mix(uGroundColor, uSkyColor, hemiT) * (0.34 + 0.30 * ao);
  // sun diffuse + ambient (sun is boosted so lit vs shadowed faces read clearly)
  vec3 diffuse = col * (ambient * skyOcc + uSunColor * ndl * shadow * 1.45);
  if (mat > 7.5 && mat < 8.5) {
    diffuse += col * uSunColor * (ndlWrap - ndl) * 0.35 * shadow; // leaf translucency
  }

  // specular: Blinn-Phong-ish GGX lobe with Fresnel
  vec3 v = normalize(uCamPos - vWorld);
  vec3 h = normalize(v + uSunDir);
  float ndh = max(dot(n, h), 0.0);
  float ndv = max(dot(n, v), 0.0);
  float shinExp = mix(220.0, 6.0, rough * rough);
  float specPow = pow(ndh, shinExp) * (1.0 + shinExp) * 0.06;
  float fres = pow(1.0 - ndv, 5.0);
  vec3 f0 = mix(vec3(0.04 + 0.30 * metal), col, metal);
  vec3 spec = (uSunColor * specPow * shadow * (ndl > 0.0 ? 1.0 : 0.0) + uSkyColor * 0.35 * fres * specScale) * f0 * specScale;
  // sky reflection hint: glossy surfaces pick up the horizon tint
  vec3 refl = reflect(-v, n);
  float skyT = pow(clamp(1.0 - max(refl.y, 0.0), 0.0, 1.0), 3.0);
  vec3 envRefl = mix(uSkyColor * 1.15, uFogColor * 1.10, skyT);
  float gloss = (1.0 - rough) * (1.0 - rough);
  spec += envRefl * gloss * specScale * (0.07 + fres * 0.85);
  // rim light for silhouettes
  float rim = pow(1.0 - ndv, 3.0);
  vec3 rimLit = uSkyColor * rim * 0.08;

  vec3 lit = diffuse + spec + rimLit + emis;
  // street-lamp pools at night (ground-weighted, glowing pavement + walls near lamps)
  if (uNight > 0.02) {
    float up = clamp(n.y * 0.65 + 0.35, 0.0, 1.0);
    lit += col * lampPools(vWorld) * uNight * (1.6 * up + 0.35);
  }

  // ---------------- distance fog
  float d = length(uCamPos - vWorld);
  float f = 1.0 - exp(-pow(d * uFogDensity, 1.6));
  f = clamp(f + (1.0 - smoothstep(0.0, 80.0, vWorld.y)) * 0.05, 0.0, 1.0);
  vec3 outCol = mix(lit, uFogColor, f);

  // ---------------- tone map (ACES fit already lands in display/sRGB space)
  vec3 fin = aces(outCol * uExposure);
  frag = vec4(fin, uAlpha);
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
uniform float uExposure;
out vec4 frag;

// --- ACES filmic tone map (Narkowicz fit)


float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}
vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec4 p0 = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(p0.xyz / p0.w - uCamPos);
  if (dir.y < 0.0) dir.y = 0.0;
  dir = normalize(dir + vec3(0.0, 0.0001, 0.0));
  float t = pow(clamp(1.0 - dir.y, 0.0, 1.0), 3.4);
  vec3 col = mix(uZenith, uHorizon, t);
  // warm scattering band toward the sun near the horizon
  float sunAz = max(dot(normalize(vec2(dir.x, dir.z) + 1e-5), normalize(vec2(uSunDir.x, uSunDir.z) + 1e-5)), 0.0);
  col += uSunColor * pow(sunAz, 3.0) * pow(clamp(1.0 - dir.y, 0.0, 1.0), 6.0) * 0.55;

  // sun disc + layered glow
  float sd = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * pow(sd, 1200.0) * 14.0;
  col += uSunColor * pow(sd, 30.0) * 0.42;
  col += uSunColor * pow(sd, 5.0) * 0.11;
  // broad horizon haze toward the sun
  col += uSunColor * pow(sd, 2.0) * 0.07 * (1.0 - smoothstep(0.0, 0.35, dir.y));

  // drifting clouds (fbm on a projected plane)
  float cl = 0.0;
  if (dir.y > 0.01) {
    vec2 cp = dir.xz / (dir.y + 0.16) * 0.85 + vec2(uTime * 0.004, uTime * 0.0015);
    float c1 = fbm(cp);
    float c2 = fbm(cp * 2.3 + vec2(3.1, 7.7));
    cl = smoothstep(0.56, 0.92, c1 * 0.7 + c2 * 0.45);
    float clD = smoothstep(0.42, 0.80, fbm(cp * 1.05 + vec2(0.06, 0.03)));
    float shade = mix(0.55, 0.92, smoothstep(0.3, 0.85, c2));
    float horizonFade = smoothstep(0.0, 0.22, dir.y);
    vec3 cloudLit = mix(uSunColor * 1.05 + 0.10, uZenith * 1.5 + vec3(0.18, 0.16, 0.16), 0.30 + 0.30 * shade);
    cloudLit = mix(cloudLit, uHorizon * 1.05, 0.28 * (1.0 - horizonFade));
    // silver lining near the sun
    cloudLit += uSunColor * pow(sd, 6.0) * 0.5;
    col = mix(col, cloudLit, cl * 0.82 * horizonFade * (1.0 - uNight * 0.85));
    col *= 1.0 - 0.30 * clD * (1.0 - cl) * horizonFade * (1.0 - uNight * 0.7);
  }

  // stars at night (stable, subtle twinkle)
  if (uNight > 0.1) {
    vec2 sp = dir.xz / max(dir.y, 0.1) * 55.0;
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    float h = hash(cell);
    float present = step(0.972, h);
    vec2 off = vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5;
    float dotR = length(f - off * 0.6);
    float star = present * smoothstep(0.10, 0.0, dotR);
    float twinkle = 0.7 + 0.3 * sin(uTime * (1.5 + h * 7.0) + h * 40.0);
    float bright = 0.35 + 1.1 * fract(h * 13.7);
    col += vec3(0.92, 0.95, 1.0) * star * twinkle * bright * uNight * smoothstep(0.05, 0.35, dir.y) * (1.0 - cl * 0.85);
  }
  // moon
  vec3 moonDir = normalize(vec3(-0.45, 0.55, -0.7));
  float md = max(dot(dir, moonDir), 0.0);
  col += vec3(0.92, 0.94, 1.0) * pow(md, 1400.0) * 5.0 * uNight;
  col += vec3(0.55, 0.65, 0.95) * pow(md, 30.0) * 0.25 * uNight;

  // distant desert haze band on the horizon
  col = mix(col, uHorizon * 1.05, pow(clamp(1.0 - dir.y, 0.0, 1.0), 9.0) * 0.55);

  vec3 fin = aces(col * uExposure);
  frag = vec4(fin, 1.0);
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
  vec3 col = pow(vColor.rgb, vec3(1.0 / 2.2));
  frag = vec4(col, vColor.a * a);
}`;

/** Depth-only pass used by the sun shadow map. */
export const SHADOW_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uLightVP, uModel;
void main() {
  gl_Position = uLightVP * uModel * vec4(aPos, 1.0);
}`;
export const SHADOW_FS = `#version 300 es
precision highp float;
out vec4 frag;
void main() { frag = vec4(gl_FragCoord.z, 0.0, 0.0, 1.0); }`;
