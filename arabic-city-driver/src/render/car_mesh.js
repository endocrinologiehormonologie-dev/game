// Sahra City Driver — modern procedural car meshes.
//
// Every car body is a lofted superellipse surface (front = -Z, right = +X):
//   · sculpted profile: nose → bonnet → beltline → boot / tailgate, shoulder
//     tumblehome and a tucked rocker
//   · circular wheel arches cut into the loft (stations are clustered on each
//     arch so the lip is crisp) with a dark inner rim behind the tyre
//   · a separate lofted cabin ("greenhouse"): raked windscreen, inset side
//     glass, domed painted roof, B pillars and a slim roof band
//   · flat designed end fascias: slim LED headlight blades + amber corner
//     markers, slatted grille, plate, lower intake; full-width LED tail bar,
//     corner clusters, plate, diffuser, exhausts
//   · mirrors, beltline strip, rocker skirt, door handles, shark fin,
//     spoiler / roof rails / taxi sign
//   · wheels: chamfered tyre, rim lip, dark dish, five spokes, hub cap
//
// `buildCar({ style, color, taxi, bakeWheels, lod })` → { vertices, wheels, spec, style }
// `buildWheel(r, width, opts)` → { vertices }

import { MeshBuilder, MAT_LIT, MAT_EMISSIVE } from './mesh.js';

/** Glossy vehicle glass: dark, sharp specular, never picks up night window lights. */
export const MAT_CARGLASS = 4;

// ---------------------------------------------------------------- vec helpers
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Smoothstep that also works with a > b (falling edge). */
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

function pushV(mb, p, n, c, m) {
  mb.pushVert(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], 0, 0, m || 0);
}

/** Piecewise smooth profile: knots = [[t, value], …] sorted by t. */
function profile(knots, t) {
  const first = knots[0], last = knots[knots.length - 1];
  if (t <= first[0]) return first[1];
  if (t >= last[0]) return last[1];
  for (let i = 0; i < knots.length - 1; i++) {
    const a = knots[i], b = knots[i + 1];
    if (t <= b[0]) {
      const s = (t - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * s * s * (3 - 2 * s);
    }
  }
  return last[1];
}

// ---------------------------------------------------------------- lofts

/**
 * Precompute face + smooth vertex normals for a closed ring loft
 * (rows[i][j] = [x, y, z]). `check = { i, j, dir }` fixes the outward side.
 */
function makeLoft(rows, check) {
  const R = rows.length, M = rows[0].length;
  const faceN = [];
  for (let i = 0; i < R - 1; i++) faceN.push(new Array(M));
  const norms = rows.map((r) => r.map(() => [0, 0, 0]));
  for (let i = 0; i < R - 1; i++) {
    for (let j = 0; j < M; j++) {
      const j2 = (j + 1) % M;
      const a = rows[i][j], b = rows[i + 1][j], c = rows[i + 1][j2], d = rows[i][j2];
      let n = cross(sub(b, a), sub(c, a));
      if (Math.hypot(n[0], n[1], n[2]) < 1e-10) n = cross(sub(c, a), sub(d, a));
      if (Math.hypot(n[0], n[1], n[2]) < 1e-10) n = [0, 1, 0];
      n = norm(n);
      faceN[i][j] = n;
      for (const [ii, jj] of [[i, j], [i + 1, j], [i + 1, j2], [i, j2]]) {
        norms[ii][jj][0] += n[0]; norms[ii][jj][1] += n[1]; norms[ii][jj][2] += n[2];
      }
    }
  }
  const ci = clamp(check.i | 0, 0, R - 2), cj = ((check.j | 0) % M + M) % M;
  const flip = dot(faceN[ci][cj], check.dir) < 0 ? -1 : 1;
  if (flip < 0) {
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < M; j++) {
      const f = faceN[i][j]; f[0] = -f[0]; f[1] = -f[1]; f[2] = -f[2];
    }
  }
  for (let i = 0; i < R; i++) for (let j = 0; j < M; j++) {
    const a = norms[i][j]; const l = Math.hypot(a[0], a[1], a[2]) || 1;
    a[0] = a[0] / l * flip; a[1] = a[1] / l * flip; a[2] = a[2] / l * flip;
  }

  function emit(mb, o) {
    for (let i = 0; i < R - 1; i++) {
      for (let j = 0; j < M; j++) {
        const j2 = (j + 1) % M;
        const p0 = rows[i][j], p1 = rows[i + 1][j], p2 = rows[i + 1][j2], p3 = rows[i][j2];
        const fn = faceN[i][j];
        // skip a bay when its four corners are coincident (pinched nose/tail ring)
        const spread = Math.abs(p1[2] - p0[2]) + Math.abs(p2[0] - p1[0]) + Math.abs(p3[0] - p0[0]);
        if (spread < 1e-6) continue;
        const q = {
          i, j,
          cx: (p0[0] + p1[0] + p2[0] + p3[0]) * 0.25,
          cy: (p0[1] + p1[1] + p2[1] + p3[1]) * 0.25,
          cz: (p0[2] + p1[2] + p2[2] + p3[2]) * 0.25,
          nx: fn[0], ny: fn[1], nz: fn[2],
        };
        const col = o.color(i, j, q);
        const mat = o.mat ? o.mat(i, j, q) : 0;
        const n0 = norms[i][j], n1 = norms[i + 1][j], n2 = norms[i + 1][j2], n3 = norms[i][j2];
        const raw = cross(sub(p1, p0), sub(p2, p0));
        if (dot(raw, fn) >= 0) {
          pushV(mb, p0, n0, col, mat); pushV(mb, p1, n1, col, mat); pushV(mb, p2, n2, col, mat);
          pushV(mb, p0, n0, col, mat); pushV(mb, p2, n2, col, mat); pushV(mb, p3, n3, col, mat);
        } else {
          pushV(mb, p0, n0, col, mat); pushV(mb, p2, n2, col, mat); pushV(mb, p1, n1, col, mat);
          pushV(mb, p0, n0, col, mat); pushV(mb, p3, n3, col, mat); pushV(mb, p2, n2, col, mat);
        }
      }
    }
  }
  return { emit };
}

/** Flat fan cap over a ring, facing `sign` (±1 along Z). */
function capRing(mb, ring, sign, color, mat) {
  const M = ring.length;
  let cx = 0, cy = 0, cz = 0;
  for (const p of ring) { cx += p[0]; cy += p[1]; cz += p[2]; }
  const cen = [cx / M, cy / M, cz / M];
  const n = [0, 0, sign];
  for (let j = 0; j < M; j++) {
    const a = ring[j], b = ring[(j + 1) % M];
    const raw = cross(sub(a, cen), sub(b, cen));
    if (dot(raw, n) >= 0) mb.tri(cen, a, b, n, color, mat);
    else mb.tri(cen, b, a, n, color, mat);
  }
}

/**
 * Superellipse ring around (0, yc) at z. `mods(y, x)` may scale |x|.
 * `zBias` (> 0) pulls the ring's corners back in z so the body end rounds
 * off in plan view (max pull-back in metres at |x| = hw).
 */
function superRing(z, hw, y0, y1, n, M, mods, zBias, zSign) {
  const yc = (y0 + y1) / 2;
  const hh = Math.max(0.004, (y1 - y0) / 2);
  const pts = new Array(M);
  for (let k = 0; k < M; k++) {
    const a = (k / M) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    let x = hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
    const y = yc + hh * Math.sign(s) * Math.pow(Math.abs(s), 2 / n);
    if (mods) x *= mods(y, x);
    let zz = z;
    if (zBias) {
      const bias = typeof zBias === 'function' ? zBias(y) : zBias;
      const f = clamp(Math.abs(x) / Math.max(0.05, hw), 0, 1);
      zz = z - zSign * bias * f * f;
    }
    pts[k] = [x, y, zz];
  }
  return pts;
}

/** Rounded-trapezoid cabin ring: bottom half-width hwB, roof hwT, domed crown. */
function trapRing(z, hwB, hwT, y0, y1, M, crown = 0.045) {
  const pts = new Array(M);
  const yc = (y0 + y1) / 2, hh = Math.max(0.004, (y1 - y0) / 2);
  const n = 4.6;
  for (let k = 0; k < M; k++) {
    const a = (k / M) * Math.PI * 2;
    const c = Math.cos(a), sn = Math.sin(a);
    let y = yc + hh * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n);
    const f = clamp((y - y0) / Math.max(0.01, y1 - y0), 0, 1);
    // slight roof crown: the top centre rises a little above the rail line
    if (sn > 0) y += crown * Math.pow(sn, 3);
    const hw = hwB + (hwT - hwB) * Math.pow(f, 0.85);
    const x = hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
    pts[k] = [x, y, z];
  }
  return pts;
}

// ---------------------------------------------------------------- lettering
// Tiny 5×7 block-capital font used for the player's named taxi ("FADI" on
// the roof sign, doors and tailgate). No fonts or textures involved: each
// glyph is rasterised into flat quads that follow the body skin.
export const CAR_INK = [0.09, 0.085, 0.08];   // dark lettering on yellow paint / lit sign
const GLYPHS = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};
export const CAR_GLYPHS = GLYPHS;

/** Width in metres of `text` at the given cell size / inter-letter gap (in cells). */
export function letteringWidth(text, cell, gap = 1.2) {
  const n = String(text).length;
  return ((n * 5 + Math.max(0, n - 1) * gap) * cell);
}

/**
 * Emit `text` as flat quads. `map(u, v)` maps text-space metres (u: along the
 * reading direction, v: up from the baseline) to a model-space point; `nrm`
 * is the outward normal (winding is derived from the map so front faces CCW).
 */
export function emitLettering(mb, text, o) {
  const cell = o.cell, gap = o.gap === undefined ? 1.2 : o.gap;
  const col = o.col || CAR_INK, mat = o.mat || MAT_LIT;
  const map = o.map, n = o.normal || [0, 0, 1];
  const str = String(text).toUpperCase();
  let cx = 0;
  for (const ch of str) {
    const g = GLYPHS[ch];
    if (!g) { cx += 5 + gap; continue; }
    for (let r = 0; r < 7; r++) {
      const row = g[r];
      let c = 0;
      while (c < 5) {
        if (row[c] !== '#') { c++; continue; }
        let c1 = c;
        while (c1 < 5 && row[c1] === '#') c1++;
        const u0 = (cx + c) * cell, u1 = (cx + c1) * cell;
        const v0 = (6 - r) * cell, v1 = (7 - r) * cell;
        const a = map(u0, v0), b = map(u1, v0), cc = map(u1, v1), d = map(u0, v1);
        // wind the quad so its geometric normal agrees with `n` (front faces CCW,
        // back faces are culled) — the map may mirror the reading direction.
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const wx = cc[0] - a[0], wy = cc[1] - a[1], wz = cc[2] - a[2];
        const gx = uy * wz - uz * wy, gy = uz * wx - ux * wz, gz = ux * wy - uy * wx;
        if (gx * n[0] + gy * n[1] + gz * n[2] >= 0) mb.quad(a, b, cc, d, n, col, mat);
        else mb.quad(b, a, d, cc, n, col, mat);
        c = c1;
      }
    }
    cx += 5 + gap;
  }
}

// ---------------------------------------------------------------- style table
// t = z / halfLength: -1 front → +1 rear.
// body:  [t, topY, hwFactor, bottomY]
// glass: [t, roofY | null (= beltline), hwFactor, roofFlag]
const STYLES = {
  sedan: {
    L: 4.62, W: 1.86, wb: 2.76, wheelR: 0.34, wheelW: 0.24,
    boxy: 4.6, shoulder: 0.075, archGap: 0.065, frontT: -0.90, rearT: 0.925,
    body: [
      [-1.00, 0.7, 0.78, 0.22],
      [-0.975, 0.72, 0.84, 0.29],
      [-0.91, 0.82, 0.94, 0.22],
      [-0.74, 0.89, 0.99, 0.185],
      [-0.50, 0.91, 1.00, 0.18],
      [-0.36, 0.93, 1.00, 0.18],
      [0.00, 0.95, 1.00, 0.18],
      [0.38, 0.97, 1.00, 0.18],
      [0.60, 0.98, 0.99, 0.19],
      [0.80, 0.97, 0.97, 0.21],
      [0.945, 0.88, 0.86, 0.28],
      [1.00, 0.78, 0.78, 0.24],
    ],
    glass: [
      [-0.36, null, 0.90, 0],
      [-0.245, 1.16, 0.86, 0],
      [-0.13, 1.40, 0.80, 1],
      [0.08, 1.44, 0.79, 1],
      [0.30, 1.43, 0.79, 1],
      [0.42, 1.27, 0.86, 0],
      [0.60, null, 0.90, 0],
    ],
    bPillars: [0.10], spoiler: false, rails: false, chrome: true,
  },
  sport: {
    L: 4.50, W: 1.96, wb: 2.70, wheelR: 0.35, wheelW: 0.27,
    boxy: 4.8, shoulder: 0.085, archGap: 0.055, frontT: -0.89, rearT: 0.93,
    body: [
      [-1.00, 0.6, 0.8, 0.19],
      [-0.97, 0.63, 0.82, 0.23],
      [-0.89, 0.72, 0.93, 0.17],
      [-0.70, 0.79, 1.00, 0.145],
      [-0.46, 0.82, 1.00, 0.14],
      [-0.30, 0.84, 1.00, 0.14],
      [0.00, 0.87, 1.00, 0.14],
      [0.40, 0.90, 1.00, 0.14],
      [0.62, 0.92, 0.99, 0.15],
      [0.82, 0.91, 0.97, 0.18],
      [0.95, 0.84, 0.86, 0.26],
      [1.00, 0.74, 0.8, 0.21],
    ],
    glass: [
      [-0.30, null, 0.90, 0],
      [-0.18, 1.07, 0.85, 0],
      [-0.06, 1.28, 0.78, 1],
      [0.12, 1.31, 0.77, 1],
      [0.30, 1.30, 0.78, 1],
      [0.42, 1.16, 0.85, 0],
      [0.62, null, 0.90, 0],
    ],
    bPillars: [0.12], spoiler: true, rails: false, chrome: true,
  },
  hatch: {
    L: 4.05, W: 1.80, wb: 2.58, wheelR: 0.33, wheelW: 0.23,
    boxy: 4.3, shoulder: 0.07, archGap: 0.06, frontT: -0.89, rearT: 0.925,
    body: [
      [-1.00, 0.72, 0.78, 0.22],
      [-0.97, 0.74, 0.84, 0.29],
      [-0.90, 0.83, 0.94, 0.22],
      [-0.72, 0.90, 0.99, 0.18],
      [-0.44, 0.92, 1.00, 0.17],
      [-0.30, 0.94, 1.00, 0.17],
      [0.00, 0.96, 1.00, 0.17],
      [0.36, 0.98, 1.00, 0.17],
      [0.64, 0.98, 0.98, 0.18],
      [0.86, 0.96, 0.95, 0.21],
      [0.96, 0.88, 0.86, 0.28],
      [1.00, 0.78, 0.78, 0.24],
    ],
    glass: [
      [-0.30, null, 0.90, 0],
      [-0.19, 1.20, 0.85, 0],
      [-0.08, 1.45, 0.79, 1],
      [0.12, 1.48, 0.78, 1],
      [0.44, 1.46, 0.78, 1],
      [0.62, 1.38, 0.81, 1],
      [0.80, 1.24, 0.87, 0],
      [0.955, null, 0.90, 0],
    ],
    bPillars: [0.16], spoiler: false, rails: false, chrome: false,
  },
  suv: {
    L: 4.76, W: 2.02, wb: 2.86, wheelR: 0.42, wheelW: 0.28,
    boxy: 5.4, shoulder: 0.065, archGap: 0.075, frontT: -0.90, rearT: 0.93,
    body: [
      [-1.00, 0.86, 0.82, 0.3],
      [-0.975, 0.92, 0.86, 0.34],
      [-0.91, 1.01, 0.95, 0.29],
      [-0.74, 1.05, 0.99, 0.26],
      [-0.48, 1.07, 1.00, 0.26],
      [-0.34, 1.09, 1.00, 0.26],
      [0.00, 1.10, 1.00, 0.26],
      [0.40, 1.11, 1.00, 0.26],
      [0.66, 1.11, 0.99, 0.27],
      [0.86, 1.09, 0.97, 0.30],
      [0.96, 1.02, 0.9, 0.36],
      [1.00, 0.9, 0.82, 0.32],
    ],
    glass: [
      [-0.34, null, 0.92, 0],
      [-0.22, 1.36, 0.87, 0],
      [-0.10, 1.68, 0.82, 1],
      [0.10, 1.70, 0.81, 1],
      [0.50, 1.69, 0.81, 1],
      [0.68, 1.62, 0.84, 1],
      [0.86, 1.42, 0.88, 0],
      [0.965, null, 0.92, 0],
    ],
    bPillars: [0.20, 0.50], spoiler: false, rails: true, chrome: false,
  },
  van: {
    L: 4.62, W: 1.92, wb: 2.90, wheelR: 0.36, wheelW: 0.24,
    boxy: 5.8, shoulder: 0.05, archGap: 0.065, frontT: -0.90, rearT: 0.93,
    body: [
      [-1.00, 0.92, 0.82, 0.34],
      [-0.97, 1.0, 0.86, 0.34],
      [-0.90, 1.1, 0.96, 0.29],
      [-0.72, 1.16, 0.99, 0.26],
      [-0.38, 1.18, 1.00, 0.26],
      [-0.20, 1.19, 1.00, 0.26],
      [0.20, 1.20, 1.00, 0.26],
      [0.60, 1.20, 1.00, 0.26],
      [0.86, 1.19, 0.99, 0.28],
      [0.97, 1.1, 0.9, 0.36],
      [1.00, 0.98, 0.82, 0.36],
    ],
    glass: [
      [-0.38, null, 0.93, 0],
      [-0.27, 1.42, 0.88, 0],
      [-0.15, 1.74, 0.84, 1],
      [0.20, 1.76, 0.84, 1],
      [0.70, 1.75, 0.84, 1],
      [0.90, 1.62, 0.88, 1],
      [0.975, 1.28, 0.92, 0],
      [0.99, null, 0.93, 0],
    ],
    bPillars: [0.26, 0.56], spoiler: false, rails: true, chrome: false,
  },
};

// ---------------------------------------------------------------- body builder

export function buildCar(opts = {}) {
  const styleName = STYLES[opts.style] ? opts.style : (opts.suv ? 'suv' : 'sedan');
  const S = STYLES[styleName];
  const lod = opts.lod === undefined ? 0 : opts.lod;
  const paint = opts.color || [0.76, 0.16, 0.12];
  const paintDark = shade(paint, 0.66);
  const trim = [0.085, 0.088, 0.095];
  const well = [0.035, 0.036, 0.040];
  const glass = [0.055, 0.075, 0.105];
  const chrome = [0.80, 0.82, 0.85];
  const plate = [0.93, 0.93, 0.89];
  const lampF = [1.00, 0.96, 0.86];
  const lampR = [1.00, 0.10, 0.07];

  const HL = S.L / 2, HW = S.W / 2;
  const MB = new MeshBuilder(lod ? 8192 : 24576);
  const zF = -S.wb / 2, zR = S.wb / 2;
  const Rarch = S.wheelR + S.archGap;
  const archDepth = S.wheelW + 0.07;

  // ---- profile accessors
  const topAt = (t) => profile(S.body.map((k) => [k[0], k[1]]), t);
  const hwAt = (t) => profile(S.body.map((k) => [k[0], k[2]]), t) * HW;
  const botAt = (t) => profile(S.body.map((k) => [k[0], k[3]]), t);

  /** Top of the wheel-arch opening at z, or -Infinity outside both arches. */
  const archTopAt = (z) => {
    let m = -Infinity;
    for (const zw of [zF, zR]) {
      const dz = z - zw;
      if (Math.abs(dz) < Rarch) m = Math.max(m, S.wheelR + Math.sqrt(Rarch * Rarch - dz * dz));
    }
    return m;
  };

  const END_ROUND = 0; // plan-view rounding disabled: end caps are designed flat fascias
  // shoulder tumblehome + rocker tuck as a multiplier on |x|
  const bodyModsAt = (t) => {
    const y0 = botAt(t), y1 = topAt(t);
    return (y) => (1 - S.shoulder * smooth(y1 - 0.15, y1, y)) * (1 - 0.085 * smooth(y0 + 0.22, y0, y));
  };

  const bodyRingAt = (z, M) => {
    const t = z / HL;
    const y0 = botAt(t), y1 = topAt(t), hw = hwAt(t);
    const mods = bodyModsAt(t);
    const at = archTopAt(z);
    const archK = at > -Infinity ? (y) => smooth(at + 0.025, at - 0.15, y) : null;
    const endK = Math.max(smooth(0.86, 1.0, -t), smooth(0.86, 1.0, t));
    // low stations at the ends are pulled back further so the face is rounded,
    // not a flat vertical slab (top of the nose stays forward for a sculpted lip)
    const yMid = (y0 + y1) / 2;
    const endSign = t < 0 ? -1 : 1;
    const biasFn = endK > 0.001 ? (y) => {
      const low = smooth(yMid, y0, y);
      return END_ROUND * HL * endK * (1 + 0.8 * low);
    } : null;
    return superRing(z, hw, y0, y1, S.boxy, M, (y) => {
      let f = mods(y);
      if (archK) f *= 1 - (archDepth / Math.max(0.3, hw)) * archK(y);
      return f;
    }, biasFn, endSign);
  };

  /** Half-width of the body skin at (t, y) — anchors trim on the surface. */
  const surfaceX = (t, y) => {
    const y0 = botAt(t), y1 = topAt(t), hw = hwAt(t);
    const yc = (y0 + y1) / 2, hh = Math.max(1e-3, (y1 - y0) / 2);
    const s = clamp((y - yc) / hh, -1, 1);
    const x = hw * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), S.boxy)), 1 / S.boxy);
    return x * bodyModsAt(t)(y);
  };

  // ---- body loft stations: end-biased base sampling + clusters on both arches
  const M = lod ? 24 : 40;
  const stations = [];
  {
    const BASE = lod ? 20 : 30;
    for (let i = 0; i <= BASE; i++) {
      const u = i / BASE;
      const t = -1 + 2 * (u < 0.5 ? 0.5 * Math.pow(u * 2, 1.2) : 1 - 0.5 * Math.pow((1 - u) * 2, 1.2));
      stations.push(t * HL);
    }
    const N = lod ? 8 : 12;
    for (const zw of [zF, zR]) {
      for (let k = 0; k <= N; k++) {
        const z = zw + Rarch * Math.cos((Math.PI * k) / N);
        if (z > -HL + 0.02 && z < HL - 0.02) stations.push(z);
      }
    }
    stations.sort((a, b) => a - b);
  }
  const zs = [];
  for (const z of stations) {
    if (!zs.length || z - zs[zs.length - 1] > 0.014) zs.push(z);
  }
  zs[0] = -HL;
  zs[zs.length - 1] = HL;

  // ---- face classifier for the body pass: only the dark underside + arch rims
  const faceKind = (q) => {
    const t = clamp(q.cz / HL, -1, 1);
    const y0 = botAt(t);
    if (q.cy < y0 + 0.035) return 'well';
    const at = archTopAt(q.cz);
    if (at > -Infinity && Math.abs(q.nx) > 0.5) {
      const rim = S.wheelR + 0.02;
      if (q.cy < rim + 0.06 && q.cy > rim - 0.10) return 'well';
    }
    return 'paint';
  };
  const kindColor = (k) => (k === 'well' ? well : paint);

  const bodyRows = zs.map((z) => bodyRingAt(z, M));
  const bodyLoft = makeLoft(bodyRows, { i: Math.floor(zs.length * 0.45), j: 0, dir: [1, 0, 0] });
  bodyLoft.emit(MB, {
    color: (i, j, q) => kindColor(faceKind(q)),
    mat: (i, j, q) => { const k = faceKind(q); return (k === 'head' || k === 'tail') ? MAT_EMISSIVE : MAT_LIT; },
  });
  capRing(MB, bodyRows[0], -1, paintDark, MAT_LIT);
  capRing(MB, bodyRows[bodyRows.length - 1], 1, paintDark, MAT_LIT);

  // ---- greenhouse (cabin) loft: trapezoidal rings (wide base, narrow roof)
  const G = S.glass;
  const GM = lod ? 14 : 20;
  const nSeg = lod ? 10 : 14;
  const gT = [], gBase = [], gTop = [], gRows = [], gSegRoof = [];
  for (let i = 0; i <= nSeg; i++) {
    const u = i / nSeg;
    const kf = u * (G.length - 1);
    const k0 = Math.min(G.length - 2, Math.floor(kf)), kt = kf - k0;
    const A = G[k0], B = G[k0 + 1];
    const t = mix(A[0], B[0], kt);
    const hwf = mix(A[2], B[2], kt);
    const base = topAt(t);
    let yTop;
    if (A[1] === null && B[1] === null) yTop = base + 0.03;
    else if (A[1] === null) yTop = mix(base + 0.03, B[1], kt);
    else if (B[1] === null) yTop = mix(A[1], base + 0.03, kt);
    else yTop = mix(A[1], B[1], kt);
    yTop = Math.max(base + 0.025, yTop);
    gT.push(t); gBase.push(base); gTop.push(yTop);
    // base sits just inside the body shoulder (no bulge); roof is narrower (tumblehome)
    const hwB = hwf * HW * 0.95;
    const hwT = Math.max(0.35, hwB - (0.135 + 0.035 * smooth(0.3, 1.0, (yTop - base) / 0.5)) * HW * 0.62);
    gRows.push(trapRing(t * HL, hwB, hwT, base - 0.035, yTop, GM, 0.04));
  }
  for (let i = 0; i < nSeg; i++) {
    const km = ((i + 0.5) / nSeg) * (G.length - 1);
    const k = Math.min(G.length - 2, Math.floor(km));
    gSegRoof.push(!!(G[k][3] && G[k + 1][3] && k > 0));
  }
  const bIdx = S.bPillars.map((bt) => {
    let best = 0, bd = 1e9;
    for (let i = 0; i <= nSeg; i++) { const d = Math.abs(gT[i] - bt); if (d < bd) { bd = d; best = i; } }
    return best;
  });
  // classify cabin faces: top faces in the roof span → painted roof;
  // forehead / tail slopes → windscreen & rear glass; the sides → side glass
  // with painted pillars at the B-pillar stations and a slim roof-rail band.
  const roofT0 = gT.find((t, i) => gTop[i] > gBase[i] + 0.12);
  const roofT1 = [...gT].reverse().find((t, i) => gTop[gT.length - 1 - i] > gBase[gT.length - 1 - i] + 0.12);
  const glassKind = (i, j, q) => {
    const t = q.cz / HL;
    const segRoof = gSegRoof[Math.min(i, gSegRoof.length - 1)];
    const len = Math.max(0.06, gTop[i] - gBase[i]);
    const h = (q.cy - gBase[i]) / len;
    const side = Math.abs(q.nx) > 0.30;
    if (q.ny > 0.62) {
      if (segRoof && t > roofT0 - 0.05 && t < roofT1 + 0.05) return 'roof';
      if (h < 0.08) return 'basecoat';
      return 'glass';
    }
    if (side) {
      if (t > roofT0 - 0.03 && t < roofT1 + 0.03 && (bIdx.includes(i) || bIdx.includes(i + 1))) return 'pillarB';
      if (h > 0.90) return 'roof';
      if (h < 0.06) return 'basecoat';
      return 'glass';
    }
    if (h < 0.07) return 'basecoat';
    if (segRoof && q.ny > 0.35) return 'roof';
    return 'glass';
  };
  const modern = !!opts.modern;
  const obsidian = [0.065, 0.068, 0.078];
  const roofPaint = modern ? obsidian : paint;
  const glassLoft = makeLoft(gRows, { i: 0, j: 0, dir: [1, 0, 0] });
  glassLoft.emit(MB, {
    color: (i, j, q) => {
      const k = glassKind(i, j, q);
      if (k === 'glass') return glass;
      if (k === 'basecoat') return trim;
      if (k === 'pillarB') return modern ? obsidian : paint;
      // keep the narrow outer side rail in body paint on modern taxi so the
      // panoramic black roof reads clearly framed like the 2026 reference
      if (modern && k === 'roof' && Math.abs(q.nx) > 0.30) return paint;
      return roofPaint;
    },
    mat: (i, j, q) => {
      const k = glassKind(i, j, q);
      if (k === 'glass') return MAT_CARGLASS;
      if (modern && k === 'roof' && Math.abs(q.nx) <= 0.30) return MAT_CARGLASS;
      return MAT_LIT;
    },
  });

  // ------------------------------------------------------------ details
  const tailHw = hwAt(0.985), noseHw = hwAt(-0.985);
  const roofY = Math.max(...gTop);
  const roofHw = Math.max(...G.map((k) => k[2])) * HW;
  const roofStartT = G.find((k) => k[3])[0];
  const roofEndT = [...G].reverse().find((k) => k[3])[0];
  const glassFrontT = G[0][0], glassRearT = G[G.length - 1][0];

  // ---- FRONT fascia (flat designed end cap at z = -HL)
  const noseY0 = botAt(-1), noseY1 = topAt(-1), noseH = noseY1 - noseY0;
  const noseMidY = (noseY0 + noseY1) / 2;
  const noseHW = hwAt(-1);
  const zF0 = -HL;
  if (modern) {
    // 2026 clean EV nose: no boxy upper grille, dark lower aero intake + splitter
    // with vertical aero fins + triangular side air-curtain vents
    const drl = [0.97, 0.99, 1.00];
    // wide lower trapezoidal intake housing & splitter lip
    MB.box(0, noseY0 + noseH * 0.14, zF0 + 0.028, noseHW * 1.18, noseH * 0.24, 0.06, obsidian);
    MB.box(0, noseY0 + 0.018, zF0 - 0.012, noseHW * 1.56, 0.036, 0.14, obsidian);
    // twin vertical aero intake fins inside the lower grille
    for (const sgn of [-1, 1]) {
      MB.box(sgn * noseHW * 0.24, noseY0 + noseH * 0.13, zF0 + 0.002, 0.032, noseH * 0.22, 0.055, obsidian, sgn * -0.18);
      // side air-curtain dark sculpted intakes below the headlights
      MB.box(sgn * noseHW * 0.78, noseY0 + noseH * 0.34, zF0 + 0.024, noseHW * 0.24, noseH * 0.30, 0.055, obsidian, sgn * 0.28);
      MB.box(sgn * noseHW * 0.88, noseY0 + noseH * 0.22, zF0 + 0.048, noseHW * 0.16, 0.045, 0.06, obsidian, sgn * 0.65);
    }
    // sharp L-shaped / razor LED DRL headlight blades with dark recessed backing
    for (const sgn of [-1, 1]) {
      // recessed dark headlight bezel
      MB.box(sgn * noseHW * 0.66, noseMidY + noseH * 0.30, zF0 + 0.020, noseHW * 0.50, 0.072, 0.045, obsidian, sgn * 0.20);
      // upper razor horizontal DRL blade wrapping the corner
      MB.box(sgn * noseHW * 0.64, noseMidY + noseH * 0.33, zF0 + 0.006, noseHW * 0.48, 0.026, 0.04, drl, sgn * 0.20, { mat: MAT_EMISSIVE });
      // outer wrap blade
      MB.box(sgn * noseHW * 0.89, noseMidY + noseH * 0.24, zF0 + 0.036, noseHW * 0.24, 0.022, 0.038, drl, sgn * 0.76, { mat: MAT_EMISSIVE });
      // signature angled lower L-hook DRL slash
      MB.box(sgn * noseHW * 0.58, noseMidY + noseH * 0.22, zF0 + 0.008, noseHW * 0.26, 0.020, 0.036, drl, sgn * -0.45, { mat: MAT_EMISSIVE });
      // tiny corner amber indicator marker
      MB.box(sgn * noseHW * 0.99, noseMidY + noseH * 0.24, zF0 + 0.074, 0.05, 0.032, 0.038, [1.0, 0.52, 0.10], sgn * 1.25, { mat: MAT_EMISSIVE });
    }
    // slim center license plate recess
    MB.box(0, noseY0 + noseH * 0.36, zF0 + 0.006, 0.42, 0.082, 0.024, plate);
  } else {
    // grille: dark panel with three slim chrome slats
    const grW = noseHW * 1.02, grH = noseH * 0.36;
    MB.box(0, noseMidY + noseH * 0.02, zF0 + 0.020, grW, grH, 0.05, trim);
    for (let k = -1; k <= 1; k++) {
      MB.box(0, noseMidY + noseH * 0.02 + k * grH * 0.30, zF0 + 0.002, grW * 0.90, 0.012, 0.04, S.chrome ? chrome : [0.16, 0.16, 0.18]);
    }
    // headlights: slim LED blade + small inner lamp, wrapping the corner
    for (const sgn of [-1, 1]) {
      MB.box(sgn * noseHW * 0.62, noseMidY + noseH * 0.30, zF0 + 0.016, noseHW * 0.44, 0.038, 0.045, lampF, sgn * 0.18, { mat: MAT_EMISSIVE });
      MB.box(sgn * noseHW * 0.86, noseMidY + noseH * 0.17, zF0 + 0.042, noseHW * 0.24, 0.024, 0.04, lampF, sgn * 0.72, { mat: MAT_EMISSIVE });
      MB.box(sgn * noseHW * 0.99, noseMidY + noseH * 0.23, zF0 + 0.075, 0.055, 0.04, 0.04, [1.0, 0.52, 0.10], sgn * 1.25, { mat: MAT_EMISSIVE });
    }
    // plate + lower intake + splitter lip
    MB.box(0, noseY0 + noseH * 0.26, zF0 + 0.004, 0.44, 0.095, 0.028, plate);
    MB.box(0, noseY0 + noseH * 0.06, zF0 + 0.055, grW * 1.02, 0.07, 0.11, trim);
  }

  // ---- REAR fascia (flat designed end cap at z = +HL)
  const tailY0 = botAt(1), tailY1 = topAt(1), tailH = tailY1 - tailY0;
  const tailMidY = (tailY0 + tailY1) / 2;
  const tailHW = hwAt(1);
  const zR0 = HL;
  if (modern) {
    // 2026 razor-thin full-width horizontal LED tail light bar inside smoked bezel
    MB.box(0, tailMidY + tailH * 0.31, zR0 - 0.018, tailHW * 1.66, 0.068, 0.052, obsidian);
    MB.box(0, tailMidY + tailH * 0.31, zR0 - 0.006, tailHW * 1.62, 0.024, 0.04, [1.0, 0.08, 0.06], 0, { mat: MAT_EMISSIVE });
    for (const sgn of [-1, 1]) {
      MB.box(sgn * tailHW * 0.74, tailMidY + tailH * 0.30, zR0 - 0.010, tailHW * 0.26, 0.048, 0.044, [1.0, 0.06, 0.05], sgn * -0.26, { mat: MAT_EMISSIVE });
      // subtle side rear bumper vent slashes
      MB.box(sgn * tailHW * 0.84, tailY0 + tailH * 0.46, zR0 - 0.028, 0.028, tailH * 0.22, 0.04, obsidian, sgn * -0.35);
    }
    // sculpted dark rear diffuser with 4 vertical aero fins
    MB.box(0, tailY0 + 0.085, zR0 - 0.042, tailHW * 1.56, 0.165, 0.12, obsidian);
    for (const fx of [-0.48, -0.18, 0.18, 0.48]) {
      MB.box(fx * tailHW, tailY0 + 0.072, zR0 - 0.008, 0.032, 0.145, 0.09, [0.11, 0.115, 0.13]);
    }
    // dark license plate recess
    MB.box(0, tailY0 + tailH * 0.22, zR0 - 0.006, 0.44, 0.092, 0.026, [0.12, 0.125, 0.14]);
  } else {
    // full-width LED light bar + corner clusters
    MB.box(0, tailMidY + tailH * 0.30, zR0 - 0.020, tailHW * 1.50, 0.052, 0.06, lampR, 0, { mat: MAT_EMISSIVE });
    for (const sgn of [-1, 1]) {
      MB.box(sgn * tailHW * 0.70, tailMidY + tailH * 0.24, zR0 - 0.022, tailHW * 0.34, 0.12, 0.06, lampR, sgn * -0.30, { mat: MAT_EMISSIVE });
    }
    // plate + diffuser + exhausts + chrome trim
    MB.box(0, tailY0 + tailH * 0.34, zR0 - 0.008, 0.44, 0.095, 0.028, plate);
    MB.box(0, tailY0 + 0.055, zR0 - 0.045, tailHW * 1.30, 0.095, 0.10, trim);
    for (const sgn of [-1, 1]) MB.box(sgn * tailHW * 0.46, tailY0 + 0.06, zR0 - 0.05, 0.10, 0.05, 0.08, chrome);
    if (S.chrome) MB.box(0, tailMidY + tailH * 0.40, zR0 - 0.008, tailHW * 1.34, 0.018, 0.04, chrome);
  }

  // ---- mirrors (anchored on the door skin at the beltline)
  const mirrorT = glassFrontT + 0.07;
  const mirrorY = topAt(mirrorT) - 0.03;
  const mirrorSideX = surfaceX(mirrorT, mirrorY);
  for (const s of [-1, 1]) {
    const mx = s * (mirrorSideX + 0.085);
    MB.box(mx, mirrorY + 0.075, mirrorT * HL, 0.14, 0.065, 0.082, modern ? obsidian : paint);
    MB.box(s * (mirrorSideX + 0.015), mirrorY + 0.035, mirrorT * HL, 0.07, 0.032, 0.045, obsidian);
    MB.box(mx - s * 0.008, mirrorY + 0.075, mirrorT * HL + 0.042, 0.11, 0.052, 0.012, glass);
  }

  // ---- beltline strip + rocker skirt + door handles following the skin
  const strip = (yOff, thick, height, col, t0, t1, n) => {
    for (let k = 0; k < n; k++) {
      const tm = mix(t0, t1, (k + 0.5) / n);
      const y = topAt(tm) + yOff;
      if (y <= botAt(tm) + 0.03) continue;
      const x = surfaceX(tm, y);
      const z0 = mix(t0, t1, k / n) * HL, z1 = mix(t0, t1, (k + 1) / n) * HL;
      const dx = surfaceX(mix(t0, t1, (k + 1) / n), y) - x;
      const yaw = Math.atan2(dx, z1 - z0);
      for (const s of [-1, 1]) MB.box(s * (x - thick * 0.35), y, (z0 + z1) / 2, thick, height, Math.abs(z1 - z0) + 0.015, col, s > 0 ? -yaw : yaw);
    }
  };
  strip(-0.055, 0.028, 0.020, modern ? obsidian : (S.chrome ? chrome : trim), glassFrontT + 0.02, glassRearT - 0.02, 6);
  const zRock0 = zF + Rarch + 0.02, zRock1 = zR - Rarch - 0.02;
  for (let k = 0; k < 5; k++) {
    const z0 = mix(zRock0, zRock1, k / 5), z1 = mix(zRock0, zRock1, (k + 1) / 5);
    const zm = (z0 + z1) / 2, tm = zm / HL;
    const y = botAt(tm) + (modern ? 0.055 : 0.075);
    const x = surfaceX(tm, y);
    for (const s of [-1, 1]) MB.box(s * (x - 0.008), y, zm, modern ? 0.068 : 0.05, modern ? 0.115 : 0.10, Math.abs(z1 - z0) + 0.015, modern ? obsidian : trim);
  }
  const handleTs = S.bPillars.map((bt) => bt - 0.085).concat([glassRearT - 0.085]);
  for (const ht of handleTs) {
    const y = topAt(ht) - 0.115;
    const x = surfaceX(ht, y);
    for (const s of [-1, 1]) {
      // flush dark door handles on modern 2026 taxi
      MB.box(s * (x + (modern ? 0.001 : 0.004)), y, ht * HL, modern ? 0.014 : 0.03, modern ? 0.026 : 0.036, modern ? 0.19 : 0.18, modern ? obsidian : (S.chrome ? chrome : trim));
    }
  }

  // ---- shark fin + spoiler + roof rails + taxi sign
  const finT = roofEndT - 0.10;
  MB.spire(0, roofY - 0.005, finT * HL, 0.055, modern ? 0.11 : 0.13, modern ? obsidian : paint, 4, Math.PI / 4);
  if (S.spoiler && !modern) {
    const sz = 0.985 * HL;
    const sy = topAt(0.985) + 0.115;
    MB.box(0, sy, sz - 0.10, tailHw * 1.58, 0.04, 0.22, paint);
    for (const s of [-1, 1]) MB.box(s * tailHw * 0.58, sy - 0.07, sz - 0.09, 0.045, 0.12, 0.14, trim);
  } else if (S.spoiler && modern) {
    // integrated sculpted body-color ducktail lip spoiler
    const sz = 0.98 * HL;
    const sy = topAt(0.98) + 0.035;
    MB.box(0, sy, sz - 0.08, tailHw * 1.52, 0.045, 0.16, paint);
    MB.box(0, sy + 0.022, sz - 0.04, tailHw * 1.48, 0.016, 0.08, obsidian);
  }
  if (S.rails) {
    const rx = roofHw * 0.74;
    const z0 = (roofStartT + 0.05) * HL, z1 = (roofEndT - 0.04) * HL;
    for (const s of [-1, 1]) {
      MB.box(s * rx, roofY - 0.01, (z0 + z1) / 2, 0.05, 0.055, z1 - z0, trim);
      MB.box(s * rx, roofY + 0.005, z0 + 0.10, 0.065, 0.075, 0.10, trim);
      MB.box(s * rx, roofY + 0.005, z1 - 0.10, 0.065, 0.075, 0.10, trim);
    }
  }
  const nameText = opts.name ? String(opts.name).toUpperCase() : '';
  if (opts.taxi && nameText) {
    // ---- named taxi: glowing roof sign reading the name + lettering on
    // the doors and tailgate (so the cab is recognisable from every angle)
    const sw = modern ? 0.78 : 0.82;
    const sh = modern ? 0.21 : 0.24;
    const sd = modern ? 0.14 : 0.16;
    const zc = (0.5 * (roofStartT + roofEndT)) * HL;
    const sy = roofY + (modern ? 0.068 : 0.095) + sh / 2;
    const frameCol = modern ? obsidian : [0.10, 0.10, 0.115];
    const signGlow = modern ? [1.0, 0.90, 0.42] : [1.0, 0.98, 0.92];
    // low-profile aero base + lit panel + dark bezel frame
    MB.box(0, roofY + (modern ? 0.025 : 0.040), zc, sw * (modern ? 0.96 : 0.80), modern ? 0.052 : 0.055, sd * (modern ? 1.55 : 1.15), frameCol);
    MB.box(0, sy, zc, sw, sh, sd, signGlow, 0, { mat: MAT_EMISSIVE });
    // name on both faces of the sign, in unlit ink (emissive material 3 so it
    // stays crisp black rather than picking up the warm sign tint). Text reads
    // left→right for a viewer facing the panel: +u → +X on the +Z face and
    // +u → −X on the −Z (front-facing) face.
    const sCell = Math.min((sw - 0.09) / ((nameText.length * 5 + (nameText.length - 1) * 1.2)), (sh * 0.74) / 7);
    const sW = letteringWidth(nameText, sCell);
    const sBase = sy - 7 * sCell / 2;
    const ink = [0.035, 0.032, 0.03];
    emitLettering(MB, nameText, {
      cell: sCell, col: ink, mat: MAT_EMISSIVE,
      map: (u, v) => [-sW / 2 + u, sBase + v, zc + sd / 2 + 0.008], normal: [0, 0, 1],
    });
    emitLettering(MB, nameText, {
      cell: sCell, col: ink, mat: MAT_EMISSIVE,
      map: (u, v) => [sW / 2 - u, sBase + v, zc - sd / 2 - 0.008], normal: [0, 0, -1],
    });
    // side trims / aero bezel of the sign
    for (const s of [-1, 1]) MB.box(s * (sw / 2 + 0.018), sy, zc, 0.036, sh + 0.01, sd + 0.045, frameCol);
    MB.box(0, sy + sh / 2 + 0.014, zc, sw + 0.072, 0.028, sd + 0.045, frameCol);
    MB.box(0, sy - sh / 2 - 0.014, zc, sw + 0.072, 0.028, sd + 0.045, frameCol);
    if (modern) {
      // slim obsidian aero top cap finishing the bezel
      MB.box(0, sy + sh / 2 + 0.030, zc, sw + 0.04, 0.012, sd + 0.02, frameCol);
    }
    // ---- tailgate lettering between the plate and the tail light bar
    const rH = modern ? tailH * 0.16 : tailH * 0.22;
    const rCell = rH / 7;
    const rW = letteringWidth(nameText, rCell);
    const rBase = modern ? (tailMidY + tailH * 0.09) : (tailY0 + tailH * 0.50);
    emitLettering(MB, nameText, {
      cell: rCell,
      map: (u, v) => [-rW / 2 + u, rBase + v, zR0 + 0.013], normal: [0, 0, 1],
    });
    // ---- door lettering + (modern) black/yellow micro-checker taxi accent stripe
    const dBand0 = zF + Rarch + 0.14, dBand1 = zR - Rarch - 0.14;
    if (modern) {
      const yBase = botAt(0) + 0.165;
      // thin solid black base stripe across lower doors
      const sqN = 18;
      const zStep = (dBand1 - dBand0) / sqN;
      for (const s of [-1, 1]) {
        // small black accent line behind FADI lettering
        for (let k = 0; k < sqN; k++) {
          const z0 = dBand0 + k * zStep;
          const zm = z0 + zStep * 0.5;
          const tM = clamp(zm / HL, -1, 1);
          const xM = surfaceX(tM, yBase) + 0.011;
          // 2-row micro-checkerboard toward the rear, matching reference photo
          if (k >= 6) {
            for (let row = 0; row < 2; row++) {
              const isBlack = (k + row) % 2 === 0;
              if (!isBlack) continue;
              const yr = yBase + row * 0.044;
              const xr = surfaceX(tM, yr) + 0.011;
              MB.box(s * xr, yr, zm, 0.012, 0.042, zStep * 0.96, obsidian);
            }
          } else if (k >= 4) {
            MB.box(s * xM, yBase + 0.022, zm, 0.012, 0.084, zStep * 0.96, obsidian);
          }
        }
      }
      // compact "FADI" lettering forward of the checker stripe
      const dCell = 0.16 / 7;
      const dW = letteringWidth(nameText, dCell);
      const dMid = dBand0 + dW * 0.42;
      const dBase = yBase - 0.012;
      for (const s of [-1, 1]) {
        const zStart = dMid + s * (dW / 2);
        emitLettering(MB, nameText, {
          cell: dCell,
          normal: [s, 0, 0],
          map: (u, v) => {
            const z = zStart - s * u;
            const y = dBase + v;
            const x = surfaceX(clamp(z / HL, -1, 1), clamp(y, botAt(z / HL) + 0.02, topAt(z / HL) - 0.02)) + 0.015;
            return [s * x, y, z];
          },
        });
      }
    } else {
      const dCell = 0.27 / 7;
      const dW = letteringWidth(nameText, dCell);
      const dMid = (dBand0 + dBand1) / 2;
      const dBandH = Math.min(dBand1 - dBand0 - 0.1, dW);
      const cell2 = Math.min(dCell, (dBandH / dW) * dCell * 1.0);
      const dW2 = letteringWidth(nameText, cell2);
      const dBase = (() => {
        const y0 = botAt(0), y1 = topAt(0);
        return y0 + (y1 - y0) * 0.40;
      })();
      // +X flank: viewer's left is +Z (reading runs toward −Z);
      // −X flank: viewer's left is −Z (reading runs toward +Z).
      for (const s of [-1, 1]) {
        const zStart = dMid + s * (dW2 / 2);
        emitLettering(MB, nameText, {
          cell: cell2,
          normal: [s, 0, 0],
          map: (u, v) => {
            const z = zStart - s * u;
            const y = dBase + v;
            const x = surfaceX(clamp(z / HL, -1, 1), clamp(y, botAt(z / HL) + 0.02, topAt(z / HL) - 0.02)) + 0.016;
            return [s * x, y, z];
          },
        });
      }
    }
  } else if (opts.taxi) {
    MB.box(0, roofY + 0.105, 0.06 * HL, 0.58, 0.17, 0.20, [1.0, 0.84, 0.25], 0, { mat: MAT_EMISSIVE });
    MB.box(0, roofY + 0.015, 0.06 * HL, 0.46, 0.05, 0.24, trim);
  }
  if (opts.police) {
    // ---- police livery: blue flank stripe, "POLICE" door lettering, roof light bar
    const navy = [0.07, 0.16, 0.42];
    const stripeY0 = botAt(0) + (topAt(0) - botAt(0)) * 0.54;
    for (const sgn of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        const t0 = mix(glassFrontT + 0.02, glassRearT - 0.02, k / 6), t1 = mix(glassFrontT + 0.02, glassRearT - 0.02, (k + 1) / 6);
        const tm = (t0 + t1) / 2, y = stripeY0;
        const x = surfaceX(tm, y);
        const dx = surfaceX(t1, y) - surfaceX(t0, y);
        const yaw = Math.atan2(dx, (t1 - t0) * HL);
        MB.box(sgn * (x + 0.008), y, tm * HL, 0.022, 0.16, Math.abs((t1 - t0) * HL) + 0.02, navy, sgn > 0 ? -yaw : yaw);
      }
    }
    // "POLICE" on both doors, wrapped onto the skin like the taxi lettering
    const pCell = 0.24 / 7;
    const pW = letteringWidth('POLICE', pCell);
    const pz0 = zF + Rarch + 0.18, pz1 = zR - Rarch - 0.18;
    const pMid = (pz0 + pz1) / 2;
    const pCell2 = Math.min(pCell, ((pz1 - pz0 - 0.1) / pW) * pCell);
    const pW2 = letteringWidth('POLICE', pCell2);
    const pBase = stripeY0 + 0.11;
    const white = [0.96, 0.96, 0.97];
    for (const sgn of [-1, 1]) {
      const zStart = pMid + sgn * (pW2 / 2);
      emitLettering(MB, 'POLICE', {
        cell: pCell2, col: white, mat: MAT_EMISSIVE, normal: [sgn, 0, 0],
        map: (u, v) => {
          const z = zStart - sgn * u, y = pBase + v;
          const x = surfaceX(clamp(z / HL, -1, 1), clamp(y, botAt(z / HL) + 0.02, topAt(z / HL) - 0.02)) + 0.022;
          return [sgn * x, y, z];
        },
      });
    }
    // roof light bar: dark base + red lamp (left) + blue lamp (right) + centre
    // clear — the lamps are dark housings here; the flashing strobes are drawn
    // dynamically on top (render/models.js buildPoliceStrobeModel) only while
    // the siren is on.
    const lbZ = (0.5 * (roofStartT + roofEndT)) * HL * 0.55;
    const lbY = roofY + 0.075;
    MB.box(0, lbY - 0.03, lbZ, 1.08, 0.055, 0.24, trim);
    MB.box(-0.36, lbY + 0.035, lbZ, 0.34, 0.105, 0.20, [0.34, 0.045, 0.04]);
    MB.box(0.36, lbY + 0.035, lbZ, 0.34, 0.105, 0.20, [0.04, 0.09, 0.34]);
    MB.box(0, lbY + 0.035, lbZ, 0.16, 0.09, 0.18, [0.62, 0.62, 0.58]);
    // push bar on the nose
    MB.box(0, noseMidY - noseH * 0.02, zF0 - 0.06, noseHW * 1.15, 0.08, 0.07, [0.10, 0.11, 0.13]);
    for (const sgn of [-1, 1]) MB.box(sgn * noseHW * 0.42, noseMidY + noseH * 0.1, zF0 - 0.06, 0.05, 0.32, 0.07, [0.10, 0.11, 0.13]);
    MB.box(0, noseMidY + noseH * 0.34, zF0 - 0.06, noseHW * 1.15, 0.07, 0.07, [0.10, 0.11, 0.13]);
  }

  // ------------------------------------------------------------ wheels
  const trackHalf = HW - S.wheelW / 2 - 0.015;
  const wheels = [];
  for (const [z, front] of [[zF, true], [zR, false]]) {
    for (const side of [-1, 1]) {
      wheels.push({ x: side * trackHalf, y: S.wheelR, z, r: S.wheelR, w: S.wheelW, side, front });
    }
  }
  if (opts.bakeWheels) {
    const wm = buildWheel(S.wheelR, S.wheelW, { lod });
    for (const w of wheels) appendTranslated(MB, wm.vertices, w.x, w.y, w.z, w.side < 0 ? Math.PI : 0);
  }

  return { vertices: MB.buildVertexArray().slice(), wheels, spec: S, style: styleName };
}

/** Copy another mesh (12-float vertices) into mb at (x,y,z), optionally yawed around Y. */
function appendTranslated(mb, verts, x, y, z, yaw) {
  const c = Math.cos(yaw || 0), s = Math.sin(yaw || 0);
  for (let i = 0; i < verts.length; i += 12) {
    const px = verts[i], py = verts[i + 1], pz = verts[i + 2];
    const nx = verts[i + 3], ny = verts[i + 4], nz = verts[i + 5];
    mb.pushVert(
      x + px * c + pz * s, y + py, z - px * s + pz * c,
      nx * c + nz * s, ny, -nx * s + nz * c,
      verts[i + 6], verts[i + 7], verts[i + 8], verts[i + 9], verts[i + 10], verts[i + 11],
    );
  }
}

// ---------------------------------------------------------------- wheel mesh
/** Wheel centred at origin, axle along X. Returns { vertices }. */
export function buildWheel(r, width, opts = {}) {
  const lod = opts.lod || 0;
  const mb = new MeshBuilder(2048);
  const tire = [0.048, 0.049, 0.055];
  const sidewall = [0.066, 0.067, 0.074];
  const rim = [0.74, 0.76, 0.79];
  const rimDark = [0.17, 0.18, 0.20];
  const hub = [0.86, 0.87, 0.89];
  const S = lod ? 14 : 20, hw = width / 2;
  const modern = !!opts.modern;
  const R = r, rimR = r * (modern ? 0.72 : 0.66), hubR = r * 0.19;

  // --- tyre: lathe of a chamfered profile around the X axis
  const prof = [
    [-hw, rimR],
    [-hw, R * (modern ? 0.90 : 0.87)],
    [-hw * (modern ? 0.88 : 0.84), R * 0.99],
    [hw * (modern ? 0.88 : 0.84), R * 0.99],
    [hw, R * (modern ? 0.90 : 0.87)],
    [hw, rimR],
  ];
  for (let p = 0; p < prof.length - 1; p++) {
    const [x0, r0] = prof[p], [x1, r1] = prof[p + 1];
    const dx = x1 - x0, dr = r1 - r0;
    const nx = -dr, nr = dx;
    const nl = Math.hypot(nx, nr) || 1;
    for (let j = 0; j < S; j++) {
      const a0 = (j / S) * Math.PI * 2, a1 = ((j + 1) / S) * Math.PI * 2;
      const pA = [x0, Math.cos(a0) * r0, Math.sin(a0) * r0];
      const pB = [x1, Math.cos(a0) * r1, Math.sin(a0) * r1];
      const pC = [x1, Math.cos(a1) * r1, Math.sin(a1) * r1];
      const pD = [x0, Math.cos(a1) * r0, Math.sin(a1) * r0];
      const am = (a0 + a1) / 2;
      const n0 = [nx / nl, (nr / nl) * Math.cos(a0), (nr / nl) * Math.sin(a0)];
      const n1 = [nx / nl, (nr / nl) * Math.cos(a1), (nr / nl) * Math.sin(a1)];
      const col = (p === 0 || p === prof.length - 2) ? sidewall : tire;
      const nRef = [nx / nl, Math.cos(am) * (nr / nl), Math.sin(am) * (nr / nl)];
      quadSmooth(mb, pA, pB, pC, pD, n0, n0, n1, n1, nRef, col, MAT_LIT);
    }
  }

  // --- rim faces on both sides (lip, dark dish, spokes, hub)
  for (const s of [-1, 1]) {
    const xr = s * (hw - 0.012);
    const n = [s, 0, 0];
    ringDisc(mb, xr, s * 0.02, rimR, rimR * 0.90, rimDark, n, S);
    ringDisc(mb, xr, s * 0.032, rimR * 1.0, rimR * (modern ? 0.89 : 0.85), modern ? [0.84, 0.86, 0.90] : rim, n, S);
    disc(mb, xr - s * 0.03, rimR * (modern ? 0.90 : 0.86), modern ? [0.08, 0.085, 0.095] : rimDark, n, S);
    if (modern) {
      // 5 swept two-tone diamond-cut turbine blades
      for (let k = 0; k < 5; k++) {
        const a0 = (k / 5) * Math.PI * 2;
        const a1 = a0 + 0.34; // turbine twist angle
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const w0 = rimR * 0.11, w1 = rimR * 0.21;
        const y0 = c0 * hubR * 0.92, z0 = s0 * hubR * 0.92;
        const y1 = c1 * rimR * 0.89, z1 = s1 * rimR * 0.89;
        const py0 = -s0 * w0, pz0 = c0 * w0;
        const py1 = -s1 * w1, pz1 = c1 * w1;
        const xf = xr + s * 0.026;
        // bright diamond-cut blade face
        quadSmooth(
          mb,
          [xf, y0 + py0 * 0.35, z0 + pz0 * 0.35],
          [xf, y1 + py1, z1 + pz1],
          [xf, y1 - py1 * 0.2, z1 - pz1 * 0.2],
          [xf, y0 - py0 * 0.35, z0 - pz0 * 0.35],
          n, n, n, n, n, [0.88, 0.90, 0.93], MAT_LIT,
        );
        // dark aero secondary fin beside each blade
        quadSmooth(
          mb,
          [xf - s * 0.006, y0 - py0 * 0.35, z0 - pz0 * 0.35],
          [xf - s * 0.006, y1 - py1 * 0.2, z1 - pz1 * 0.2],
          [xf - s * 0.006, y1 - py1 * 1.15, z1 - pz1 * 1.15],
          [xf - s * 0.006, y0 - py0 * 1.1, z0 - pz0 * 1.1],
          n, n, n, n, n, [0.20, 0.22, 0.25], MAT_LIT,
        );
      }
      disc(mb, xr + s * 0.032, hubR, [0.10, 0.11, 0.13], n, 10);
      disc(mb, xr + s * 0.039, hubR * 0.56, [0.86, 0.88, 0.91], n, 10);
      disc(mb, xr + s * 0.043, hubR * 0.26, [0.10, 0.11, 0.13], n, 8);
    } else {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + 0.2;
        const halfW = 0.13;
        const ca = Math.cos(a), sa = Math.sin(a);
        const y0 = ca * hubR * 0.9, z0 = sa * hubR * 0.9;
        const y1 = ca * rimR * 0.86, z1 = sa * rimR * 0.86;
        const py = -sa * rimR * halfW, pz = ca * rimR * halfW;
        const xf = xr + s * 0.022;
        const A = [xf, y0 + py * 0.42, z0 + pz * 0.42];
        const B = [xf, y1 + py, z1 + pz];
        const C = [xf, y1 - py, z1 - pz];
        const D = [xf, y0 - py * 0.42, z0 - pz * 0.42];
        quadSmooth(mb, A, B, C, D, n, n, n, n, n, rim, MAT_LIT);
      }
      disc(mb, xr + s * 0.03, hubR, hub, n, 10);
      disc(mb, xr + s * 0.04, hubR * 0.42, rimDark, n, 8);
    }
  }
  return { vertices: mb.buildVertexArray().slice() };
}

function quadSmooth(mb, a, b, c, d, na, nb, nc, nd, refN, col, mat) {
  const raw = cross(sub(b, a), sub(c, a));
  if (dot(raw, refN) >= 0) {
    pushV(mb, a, na, col, mat); pushV(mb, b, nb, col, mat); pushV(mb, c, nc, col, mat);
    pushV(mb, a, na, col, mat); pushV(mb, c, nc, col, mat); pushV(mb, d, nd, col, mat);
  } else {
    pushV(mb, a, na, col, mat); pushV(mb, c, nc, col, mat); pushV(mb, b, nb, col, mat);
    pushV(mb, a, na, col, mat); pushV(mb, d, nd, col, mat); pushV(mb, c, nc, col, mat);
  }
}

/** Flat disc perpendicular to X at x, radius r, facing n. */
function disc(mb, x, r, col, n, segs) {
  const S = segs || 16;
  const cen = [x, 0, 0];
  for (let j = 0; j < S; j++) {
    const a0 = (j / S) * Math.PI * 2, a1 = ((j + 1) / S) * Math.PI * 2;
    const p0 = [x, Math.cos(a0) * r, Math.sin(a0) * r];
    const p1 = [x, Math.cos(a1) * r, Math.sin(a1) * r];
    const raw = cross(sub(p0, cen), sub(p1, cen));
    if (dot(raw, n) >= 0) mb.tri(cen, p0, p1, n, col, MAT_LIT);
    else mb.tri(cen, p1, p0, n, col, MAT_LIT);
  }
}

/** Annulus between rOuter (at x) and rInner (at x + dx), facing n. */
function ringDisc(mb, x, dx, rOuter, rInner, col, n, segs) {
  const S = segs || 16;
  const x2 = x + dx;
  for (let j = 0; j < S; j++) {
    const a0 = (j / S) * Math.PI * 2, a1 = ((j + 1) / S) * Math.PI * 2;
    const o0 = [x, Math.cos(a0) * rOuter, Math.sin(a0) * rOuter];
    const o1 = [x, Math.cos(a1) * rOuter, Math.sin(a1) * rOuter];
    const i0 = [x2, Math.cos(a0) * rInner, Math.sin(a0) * rInner];
    const i1 = [x2, Math.cos(a1) * rInner, Math.sin(a1) * rInner];
    quadSmooth(mb, o0, o1, i1, i0, n, n, n, n, n, col, MAT_LIT);
  }
}

export const CAR_STYLES = Object.keys(STYLES);
