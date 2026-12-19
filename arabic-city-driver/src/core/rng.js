// Sahra City Driver — deterministic pseudo random numbers (pure).
// The whole city is generated from a seed string, so every player gets the
// exact same Sahra and automated tests can assert on it.

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Independent stream derived from a seed string + salt. */
export function rngFor(seedStr, salt = 0) {
  return mulberry32((hashString(String(seedStr)) + Math.imul(salt + 1, 0x9E3779B9)) >>> 0);
}

export function rngRange(rng, a, b) { return a + (b - a) * rng(); }
export function rngInt(rng, a, b) { return a + Math.floor(rng() * (b - a)); } // [a, b)
export function rngPick(rng, arr) { return arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))]; }
export function rngChance(rng, p) { return rng() < p; }

/** 2D hash in [0,1) — mirrors the hash used by the fragment shaders. */
export function hash2(ix, iz) {
  let x = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
