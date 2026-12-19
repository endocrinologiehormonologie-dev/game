// Sahra City Driver — time of day, sun, sky and fog environment (pure).

import { norm3, clamp, lerp, smoothstep } from '../core/math.js';

export const LIGHT_PRESETS = {
  noon: {
    sunDir: [0.32, 0.88, 0.34],
    sunColor: [1.0, 0.96, 0.86], sunIntensity: 1.0,
    skyColor: [0.62, 0.74, 0.92], groundColor: [0.50, 0.44, 0.34],
    zenith: [0.22, 0.48, 0.86], horizon: [0.78, 0.84, 0.90],
    fogColor: [0.80, 0.82, 0.84], fogDensity: 0.00085,
    night: 0,
  },
  golden: {
    sunDir: [0.72, 0.26, 0.36],
    sunColor: [1.0, 0.72, 0.42], sunIntensity: 1.0,
    skyColor: [0.55, 0.52, 0.62], groundColor: [0.44, 0.33, 0.22],
    zenith: [0.28, 0.34, 0.62], horizon: [0.98, 0.66, 0.36],
    fogColor: [0.90, 0.68, 0.46], fogDensity: 0.00115,
    night: 0.12,
  },
  night: {
    sunDir: [-0.42, 0.55, -0.62],
    sunColor: [0.52, 0.60, 0.88], sunIntensity: 0.62,
    skyColor: [0.17, 0.21, 0.36], groundColor: [0.11, 0.11, 0.16],
    zenith: [0.02, 0.03, 0.09], horizon: [0.08, 0.10, 0.19],
    fogColor: [0.07, 0.09, 0.15], fogDensity: 0.0015,
    night: 1.0,
  },
};

const KEYS = ['sunDir', 'sunColor', 'sunIntensity', 'skyColor', 'groundColor', 'zenith', 'horizon', 'fogColor', 'fogDensity', 'night'];

export function blendPreset(a, b, t) {
  const out = {};
  for (const k of KEYS) {
    const va = a[k], vb = b[k];
    if (Array.isArray(va)) out[k] = va.map((v, i) => lerp(v, vb[i], t));
    else out[k] = lerp(va, vb, t);
  }
  return out;
}

/** Sample the "auto cycle" (noon → golden → night → golden → noon …) at phase [0..1). */
export function autoPreset(phase) {
  const p = ((phase % 1) + 1) % 1;
  // 0..0.25 noon→golden, 0.25..0.5 golden→night, 0.5..0.75 night→golden, 0.75..1 golden→noon
  if (p < 0.25) return blendPreset(LIGHT_PRESETS.noon, LIGHT_PRESETS.golden, smoothstep(0, 1, p / 0.25));
  if (p < 0.5) return blendPreset(LIGHT_PRESETS.golden, LIGHT_PRESETS.night, smoothstep(0, 1, (p - 0.25) / 0.25));
  if (p < 0.75) return blendPreset(LIGHT_PRESETS.night, LIGHT_PRESETS.golden, smoothstep(0, 1, (p - 0.5) / 0.25));
  return blendPreset(LIGHT_PRESETS.golden, LIGHT_PRESETS.noon, smoothstep(0, 1, (p - 0.75) / 0.25));
}

export function createEnvironment(mode = 'golden') {
  return { mode, phase: 0.1, time: 0, current: clonePreset(LIGHT_PRESETS[mode] || LIGHT_PRESETS.golden), target: null };
}

function clonePreset(p) { return JSON.parse(JSON.stringify(p)); }

export function presetFor(mode, phase) {
  if (mode === 'auto') return autoPreset(phase);
  return LIGHT_PRESETS[mode] || LIGHT_PRESETS.golden;
}

/** Advance the environment (auto cycle moves the phase; all modes smooth-blend). */
export function stepEnvironment(env, dt, mode) {
  env.mode = mode;
  env.time += dt;
  if (mode === 'auto') env.phase = (env.phase + dt / 180) % 1; // full cycle in 3 minutes
  const target = presetFor(mode, env.phase);
  const k = 1 - Math.exp(-2.2 * dt);
  for (const key of KEYS) {
    if (Array.isArray(env.current[key])) {
      for (let i = 0; i < env.current[key].length; i++) env.current[key][i] = lerp(env.current[key][i], target[key][i], k);
    } else env.current[key] = lerp(env.current[key], target[key], k);
  }
  return env.current;
}

export function viewEnvironment(env) {
  const c = env.current;
  return {
    sunDir: norm3(c.sunDir),
    sunColor: c.sunColor.map((v) => v * c.sunIntensity),
    skyColor: c.skyColor,
    groundColor: c.groundColor,
    zenith: c.zenith,
    horizon: c.horizon,
    fogColor: c.fogColor,
    fogDensity: c.fogDensity,
    night: clamp(c.night, 0, 1),
  };
}
