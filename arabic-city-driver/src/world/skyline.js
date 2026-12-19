// Sahra City Driver — skyline occlusion field.
// A coarse 2D grid over the city storing the max building height per cell
// (a 3×3 candidate-winner "max-heap"), uploaded as a texture and sampled in
// the shader to darken streets and ground shadows. Pure: no GL here.

export const SKYLINE_SIZE = 96;          // cells per side
export const SKYLINE_EXTENT = 820;       // world units covered (±410 from centre)

export function createSkyline() {
  return { size: SKYLINE_SIZE, extent: SKYLINE_EXTENT, data: new Uint8Array(SKYLINE_SIZE * SKYLINE_SIZE) };
}

function cellFor(x, z) {
  const s = SKYLINE_SIZE, e = SKYLINE_EXTENT;
  const cx = Math.floor(((x + e) / (2 * e)) * s);
  const cz = Math.floor(((z + e) / (2 * e)) * s);
  if (cx < 0 || cz < 0 || cx >= s || cz >= s) return -1;
  return cz * s + cx;
}

/** Splat a building footprint (AABB) with its height into the field. */
export function splatBuilding(sky, x, z, hw, hd, h) {
  const s = sky.size, e = sky.extent;
  const x0 = Math.max(0, Math.floor(((x - hw + e) / (2 * e)) * s));
  const x1 = Math.min(s - 1, Math.floor(((x + hw + e) / (2 * e)) * s));
  const z0 = Math.max(0, Math.floor(((z - hd + e) / (2 * e)) * s));
  const z1 = Math.min(s - 1, Math.floor(((z + hd + e) / (2 * e)) * s));
  const v = Math.min(255, Math.round(h * 4)); // 4 units per unit height (255 ≈ 63.75m)
  for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
    const i = cz * s + cx;
    if (v > sky.data[i]) sky.data[i] = v;
  }
}

/** Read height (world units) at a world position. */
export function skylineAt(sky, x, z) {
  const i = cellFor(x, z);
  return i < 0 ? 0 : sky.data[i] / 4;
}

/**
 * Horizon factor for the ground/shadow term at world (x,z), looking along the
 * direction *toward* the sun (sunDir.xz): returns 0 (fully lit) .. 1 (occluded).
 * March a few coarse steps across the skyline field accumulating the max
 * elevation angle; compare with the sun elevation.
 */
export function skylineOcclusion(sky, x, z, sunDirX, sunDirZ, sunDirY) {
  const len = Math.hypot(sunDirX, sunDirZ);
  if (len < 1e-4) return 0;
  const dx = sunDirX / len, dz = sunDirZ / len;
  const sunElev = Math.atan2(Math.max(0.001, sunDirY), len); // radians above horizon
  let occ = 0;
  const s = sky.size, e = sky.extent;
  let prevH = 0;
  for (let step = 1; step <= 6; step++) {
    const dist = step * 14;
    const h = skylineAt(sky, x + dx * dist, z + dz * dist);
    const elev = Math.atan2(h, dist);
    // weight by proximity; the tallest nearby blocker dominates
    const w = 1 / step;
    occ = Math.max(occ, Math.min(1, Math.max(0, (elev - sunElev * 0.35) / Math.max(0.25, sunElev)) * w + occ * 0.35));
    prevH = h;
  }
  void prevH; void s; void e;
  return Math.min(1, occ);
}

/** Bake the skyline from the collider list (only tall, above-ground boxes). */
export function buildSkylineFromColliders(colliders) {
  const sky = createSkyline();
  for (const c of colliders) {
    if (c.y === 0 && c.h > 3) splatBuilding(sky, c.x, c.z, c.hw, c.hd, c.h);
  }
  return sky;
}

/** Create a small RGBA texture payload (luma in R, coarse blur in G). */
export function skylineTexels(sky) {
  const out = new Uint8Array(sky.size * sky.size * 4);
  for (let i = 0; i < sky.data.length; i++) {
    const v = sky.data[i];
    out[i * 4] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}
