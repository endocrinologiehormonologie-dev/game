// Sahra City Driver — dynamic traffic-signal lamp faces (pure CPU, no GL).
//
// The static city mesh carries the poles + housings; the glowing lamps are
// streamed every frame into one dynamic mesh (one draw call for every signal
// in range). Each lamp is a single quad facing the traffic that it controls:
//   NE corner (cx+D, cz-D) faces +Z  → northbound  (NS signal)
//   SW corner (cx-D, cz+D) faces −Z  → southbound  (NS signal)
//   NW corner (cx-D, cz-D) faces +X  → westbound   (EW signal)
//   SE corner (cx+D, cz+D) faces −X  → eastbound   (EW signal)
// Lit lamps use the emissive material so they glow day and night; unlit lamps
// are drawn as dark glass.

import { signalAt } from '../sim/signals.js';
import { MAT_EMISSIVE, MAT_LIT } from './mesh.js';

export const SIG_VERT_CAP = 128;          // lamps per frame (4 per intersection × 32 intersections)
export const SIG_VERTS_PER_LAMP = 6;

const LAMP_Y = [4.43, 4.05, 3.67];        // red, amber, green (matches the housing)
const D = 9.2;                            // pole offset from the junction centre (ROAD/2 + 1.2)

const LIT = [
  [1.00, 0.10, 0.06],    // red
  [1.00, 0.68, 0.08],    // amber
  [0.10, 0.95, 0.30],    // green
];
const DARK = [
  [0.16, 0.025, 0.02],
  [0.16, 0.11, 0.02],
  [0.02, 0.13, 0.05],
];

/**
 * Fill `data` (Float32Array, SIG_VERT_CAP * 6 * 12 floats) with the lamp quads
 * for intersections near `eye`, and return the number of vertices written.
 * `signals` is the signal clock (state read via signals.t).
 */
export function buildSignalLamps(data, layout, signals, eye, range = 150) {
  const grid = layout.GRID;
  const R2 = range * range;
  let o = 0;
  let lamps = 0;
  for (let i = 0; i <= grid; i++) {
    const cx = layout.streetC(i);
    if (Math.abs(cx - eye[0]) > range + 24) continue;
    for (let j = 0; j <= grid; j++) {
      const cz = layout.streetC(j);
      if (Math.abs(cz - eye[2]) > range + 24) continue;
      const dx = cx - eye[0], dz = cz - eye[2];
      if (dx * dx + dz * dz > R2) continue;
      if (lamps + 4 > SIG_VERT_CAP) break;
      const st = signalAt(i, j, signals.t);
      const nsLit = st.ns === 'green' ? 2 : st.ns === 'yellow' ? 1 : 0;
      const ewLit = st.ew === 'green' ? 2 : st.ew === 'yellow' ? 1 : 0;
      // corner → direction: [dx, dz, nx, nz, litIndex]
      const corners = [
        [1, -1, 0, 1, nsLit],    // NE faces +Z
        [-1, 1, 0, -1, nsLit],   // SW faces −Z
        [-1, -1, 1, 0, ewLit],   // NW faces +X
        [1, 1, -1, 0, ewLit],    // SE faces −X
      ];
      for (const [sx, sz, nx, nz, lit] of corners) {
        const px = cx + sx * D, pz = cz + sz * D;
        for (let k = 0; k < 3; k++) {
          const y = LAMP_Y[k];
          const col = k === lit ? LIT[k] : DARK[k];
          const fx = px + nx * 0.236, fz = pz + nz * 0.236;
          // quad half extents: horizontal tangent (perpendicular to normal)
          const tx = -nz * 0.10, tz = nx * 0.10;
          const hy = 0.115;
          // CCW from outside (the side the normal points to)
          const p0 = [fx - tx, y - hy, fz - tz];
          const p1 = [fx + tx, y - hy, fz + tz];
          const p2 = [fx + tx, y + hy, fz + tz];
          const p3 = [fx - tx, y + hy, fz - tz];
          const quad = [p0, p2, p1, p0, p3, p2];
          for (const p of quad) {
            data[o++] = p[0]; data[o++] = p[1]; data[o++] = p[2];
            data[o++] = nx; data[o++] = 0; data[o++] = nz;
            data[o++] = col[0]; data[o++] = col[1]; data[o++] = col[2];
            data[o++] = 0; data[o++] = 0; data[o++] = MAT_EMISSIVE;
          }
        }
        lamps++;
      }
    }
  }
  return o / 12;
}
