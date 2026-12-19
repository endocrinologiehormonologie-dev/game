// Sahra City Driver — procedural city geometry (pure data; no GL).
// Builds the whole medina into the supplied MeshBuilder and returns the
// metadata the simulation & renderer need: colliders, traffic lanes, check
// points, lantern spots, chunk marks for frustum culling.

import { MeshBuilder, STRIDE, MAT_LIT, MAT_WINDOW, MAT_ASPHALT, MAT_EMISSIVE } from '../render/mesh.js';
import { rngFor, rngRange, rngPick, rngChance } from '../core/rng.js';
import { CITY, SpatialHash } from './layout.js';
import { buildSkylineFromColliders } from './skyline.js';

// ---------------------------------------------------------------- palette
export const PAL = {
  sand: [0.86, 0.75, 0.57],
  sandDark: [0.78, 0.66, 0.48],
  sandstone: [
    [0.94, 0.88, 0.75], [0.90, 0.81, 0.64], [0.86, 0.73, 0.56],
    [0.91, 0.85, 0.71], [0.81, 0.67, 0.51], [0.95, 0.91, 0.83],
  ],
  plaster: [[0.97, 0.94, 0.88], [0.93, 0.87, 0.78], [0.88, 0.80, 0.68]],
  white: [0.96, 0.94, 0.90],
  cream: [0.95, 0.92, 0.83],
  gold: [0.90, 0.70, 0.26],
  goldDark: [0.72, 0.54, 0.18],
  asphalt: [0.20, 0.195, 0.195],
  line: [0.86, 0.84, 0.78],
  walk: [0.83, 0.77, 0.67],
  glass: [0.13, 0.17, 0.24],
  door: [0.32, 0.18, 0.11],
  wood: [0.45, 0.30, 0.18],
  woodDark: [0.32, 0.21, 0.13],
  trunk: [0.48, 0.36, 0.23],
  leaf: [0.25, 0.46, 0.2],
  leafDry: [0.45, 0.48, 0.24],
  water: [0.30, 0.56, 0.68],
  awnings: [
    [0.78, 0.25, 0.20], [0.20, 0.55, 0.32], [0.86, 0.56, 0.16],
    [0.48, 0.30, 0.58], [0.86, 0.70, 0.20], [0.2, 0.44, 0.66],
    [0.72, 0.20, 0.36], [0.16, 0.52, 0.52],
  ],
  rock: [0.62, 0.53, 0.41],
  rockDark: [0.5, 0.43, 0.34],
  wall: [0.82, 0.70, 0.53],
  wallDark: [0.72, 0.60, 0.44],
  teal: [0.16, 0.42, 0.44],
  blue: [0.20, 0.36, 0.58],
  red: [0.62, 0.18, 0.14],
};

// ---------------------------------------------------------------- helpers

/** Horizontal quad with correct CCW winding seen from above (normal +Y). */
function gquad(mb, x0, z0, x1, z1, y, col, mat, uv) {
  // (−x,+z) → (+x,+z) → (+x,−z) → (−x,−z) gives e1×e2 = +Y
  mb.quadUV([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], col, mat || MAT_LIT, uv || null);
}


function addBoxCollider(colliders, x, z, hw, hd, y = 0, h = 12) {
  colliders.push({ x, z, hw, hd, y, h });
}

/** One townhouse / medina building with windows, door, awning, roof furniture. */
function building(mb, rng, x, z, w, d, h, col, colliders, opts = {}) {
  const style = opts.style || 'flat';
  mb.box(x, h / 2, z, w, h, d, col, 0, { topCol: [col[0] * 0.94, col[1] * 0.94, col[2] * 0.94] });
  // parapet
  mb.box(x, h + 0.35, z, w + 0.5, 0.7, d + 0.5, col);
  addBoxCollider(colliders, x, z, w / 2 + 0.2, d / 2 + 0.2, 0, h);

  const winCol = PAL.glass;
  const winW = 1.3, winH = 1.75;
  const floorH = 3.4, firstY = 3.1;
  const colsZ = Math.max(1, Math.floor((w - 2.4) / 3.4));
  const colsX = Math.max(1, Math.floor((d - 2.4) / 3.4));
  const floors = Math.max(1, Math.floor((h - firstY - 0.6) / floorH));
  for (let f = 0; f < floors; f++) {
    const y = firstY + f * floorH;
    for (let c = 0; c < colsZ; c++) {
      const off = (c - (colsZ - 1) / 2) * 3.4;
      addWindow(mb, rng, col, x + off, y, z - d / 2 - 0.02, winW, winH, 'z', -1);
      addWindow(mb, rng, col, x + off, y, z + d / 2 + 0.02, winW, winH, 'z', 1);
    }
    for (let c = 0; c < colsX; c++) {
      const off = (c - (colsX - 1) / 2) * 3.4;
      addWindow(mb, rng, col, x + w / 2 + 0.02, y, z + off, winW, winH, 'x', 1);
      addWindow(mb, rng, col, x - w / 2 - 0.02, y, z + off, winW, winH, 'x', -1);
    }
  }
  // door on the south face (+Z) or a random side
  const side = opts.doorSide !== undefined ? opts.doorSide : rngPick(rng, [0, 1, 2, 3]);
  const dOff = (rng() - 0.5) * Math.max(0, (side < 2 ? w : d) - 6);
  let dx = x, dz = z, dAxis = 'z', dSign = 1;
  if (side === 0) { dz = z + d / 2 + 0.03; dAxis = 'z'; dSign = 1; dx += dOff; }
  else if (side === 1) { dz = z - d / 2 - 0.03; dAxis = 'z'; dSign = -1; dx += dOff; }
  else if (side === 2) { dx = x + w / 2 + 0.03; dAxis = 'x'; dSign = 1; dz += dOff; }
  else { dx = x - w / 2 - 0.03; dAxis = 'x'; dSign = -1; dz += dOff; }
  mb.wallPanel(dx, 1.55, dz, 2.2, 3.1, dAxis, dSign, PAL.door, MAT_LIT);
  mb.wallPanel(dx, 3.35, dz, 2.8, 0.45, dAxis, dSign, PAL.woodDark, MAT_LIT); // lintel
  // awning over some doors
  if (rngChance(rng, 0.45)) {
    const awn = rngPick(rng, PAL.awnings);
    if (dAxis === 'z') {
      mb.box(dx, 3.7, dz + dSign * 0.85, 3.4, 0.16, 1.7, awn);
      mb.box(dx - 1.6, 2.7, dz + dSign * 1.4, 0.16, 2.2, 0.16, PAL.woodDark);
      mb.box(dx + 1.6, 2.7, dz + dSign * 1.4, 0.16, 2.2, 0.16, PAL.woodDark);
    } else {
      mb.box(dx + dSign * 0.85, 3.7, dz, 1.7, 0.16, 3.4, awn);
      mb.box(dx + dSign * 1.4, 2.7, dz - 1.6, 0.16, 2.2, 0.16, PAL.woodDark);
      mb.box(dx + dSign * 1.4, 2.7, dz + 1.6, 0.16, 2.2, 0.16, PAL.woodDark);
    }
  }
  // roof details: AC units, water tank, satellite dish
  if (h > 10 && rngChance(rng, 0.6)) {
    const rx = x + (rng() - 0.5) * (w - 6), rz = z + (rng() - 0.5) * (d - 6);
    mb.box(rx, h + 0.9, rz, 1.6, 1.0, 1.2, [0.78, 0.78, 0.78]);
  }
  if (rngChance(rng, 0.35)) {
    const rx = x + (rng() - 0.5) * (w - 5), rz = z + (rng() - 0.5) * (d - 5);
    mb.cyl(rx, h + 0.7, rz, 0.95, 0.95, h + 2.2, [0.32, 0.34, 0.38], 8);
  }
  if (style === 'gable' && h < 12) {
    mb.gable(x, h + 0.7, z, w * 0.92, d * 0.92, 2.2, [col[0] * 0.9, col[1] * 0.86, col[2] * 0.82], w >= d);
  }
}

function addWindow(mb, rng, wallCol, x, y, z, w, h, axis, sign) {
  // frame (lighter stone) + recessed dark glass; glass material = MAT_WINDOW
  const fr = [wallCol[0] * 0.8, wallCol[1] * 0.76, wallCol[2] * 0.7];
  mb.wallPanel(x, y, z, w + 0.28, h + 0.28, axis, sign, fr, MAT_LIT);
  const s2 = sign * 1;
  if (axis === 'z') mb.wallPanel(x, y, z + s2 * 0.02, w, h, axis, sign, PAL.glass, MAT_WINDOW);
  else mb.wallPanel(x + s2 * 0.02, y, z, w, h, axis, sign, PAL.glass, MAT_WINDOW);
}

/** Low decorative boundary wall + gate pylons for the city wall. */
function cityWall(mb, L, colliders) {
  const { HALF, GRID } = L;
  const t = CITY.WALL_T, h = CITY.WALL_H + 2.2, base = 1.4;
  const wallCol = PAL.wall, dark = PAL.wallDark;
  // Each side has a gap at the centre gate (street index 4) of width 26.
  const gateHalf = 13;
  const gatePos = L.streetC(4);
  // fight: run along each side between corner towers and the gate
  const segs = [];
  for (let side = 0; side < 4; side++) {
    const a0 = -HALF, a1 = gatePos - gateHalf, b0 = gatePos + gateHalf, b1 = HALF;
    segs.push({ side, from: a0, to: a1 }, { side, from: b0, to: b1 });
  }
  for (const s of segs) {
    const len = s.to - s.from, mid = (s.from + s.to) / 2;
    if (s.side === 0) { // north side: z = -HALF
      mb.box(mid, h / 2, -HALF - t / 2 + t, len, h, t, wallCol, 0, { topCol: dark });
      addBoxCollider(colliders, mid, -HALF + t / 2, len / 2, t / 2 + 0.2, 0, h);
    } else if (s.side === 1) { // south
      mb.box(mid, h / 2, HALF - t / 2, len, h, t, wallCol, 0, { topCol: dark });
      addBoxCollider(colliders, mid, HALF - t / 2, len / 2, t / 2 + 0.2, 0, h);
    } else if (s.side === 2) { // west
      mb.box(-HALF + t / 2, h / 2, mid, t, h, len, wallCol, 0, { topCol: dark });
      addBoxCollider(colliders, -HALF + t / 2, mid, t / 2 + 0.2, len / 2, 0, h);
    } else { // east
      mb.box(HALF - t / 2, h / 2, mid, t, h, len, wallCol, 0, { topCol: dark });
      addBoxCollider(colliders, HALF - t / 2, mid, t / 2 + 0.2, len / 2, 0, h);
    }
  }
  // Corner towers (square, crenellated with a small dome)
  for (const [cx, cz] of [[-HALF, -HALF], [HALF, -HALF], [-HALF, HALF], [HALF, HALF]]) {
    mb.box(cx, 12, cz, 10, 24, 10, wallCol, 0, { topCol: dark });
    mb.box(cx, 24.4, cz, 11, 0.8, 11, dark);
    mb.dome(cx, 24.8, cz, 4.4, PAL.gold, 14, 6);
    addBoxCollider(colliders, cx, cz, 5, 5, 0, 24);
  }
  // Gatehouses (north/south/east/west) with arched opening and twin towers
  for (const g of L.gates) {
    const along = g.side === 'north' || g.side === 'south';
    const sx = along ? 1 : 0, sz = along ? 0 : 1;
    const px = g.x, pz = g.z;
    // twin pylons either side of the opening
    for (const off of [-gateHalf - 1.5, gateHalf + 1.5]) {
      const x = px + sx * off, z = pz + sz * off;
      const w = along ? 5 : 9, d = along ? 9 : 5;
      mb.box(x, 10, z, w, 20, d, PAL.plaster[0], 0, { topCol: dark });
      mb.box(x, 20.4, z, w + 1, 0.8, d + 1, dark);
      mb.dome(x, 20.8, z, 3.2, PAL.gold, 12, 6);
      addBoxCollider(colliders, x, z, w / 2, d / 2, 0, 20);
    }
    // arch lintel above the opening
    const lintelW = along ? gateHalf * 2 + 6 : 9, lintelD = along ? 9 : gateHalf * 2 + 6;
    mb.box(px, 20.5, pz, lintelW, 5.5, lintelD, PAL.plaster[0], 0, { topCol: dark });
    mb.box(px, 23.6, pz, lintelW + 1.2, 1.0, lintelD + 1.2, dark);
    // crenellations
    for (let c = -2; c <= 2; c++) {
      const off = c * (along ? gateHalf * 0.75 : gateHalf * 0.75);
      mb.box(px + sx * off, 25.2, pz + sz * off, along ? 3.2 : lintelW, 1.6, along ? lintelD : 3.2, dark);
    }
    // hanging banner
    mb.wallPanel(px + (along ? 0 : (g.side === 'east' ? -4.6 : 4.6)), 14, pz + (along ? (g.side === 'south' ? -4.6 : 4.6) : 0), 5, 7, along ? 'x' : 'z', g.side === 'south' || g.side === 'east' ? -1 : 1, PAL.teal, MAT_LIT);
  }
}

function mosque(mb, rng, cx, cz, colliders) {
  const cream = PAL.cream, gold = PAL.gold, goldDark = PAL.goldDark;
  const W = 44, H = 13, D = 44;
  // plinth
  mb.box(cx, 0.35, cz, W + 6, 0.7, D + 6, PAL.walk);
  // prayer hall
  mb.box(cx, H / 2 + 0.5, cz, W, H, D, cream, 0, { topCol: [0.9, 0.86, 0.76] });
  mb.box(cx, H + 0.9, cz, W + 1, 0.8, D + 1, cream);
  addBoxCollider(colliders, cx, cz, W / 2 + 0.3, D / 2 + 0.3, 0, H + 14);
  // main dome on a drum
  mb.cyl(cx, H + 1.3, cz, 12.5, 12.5, H + 3.6, cream, 24, false);
  mb.dome(cx, H + 3.6, cz, 12.8, gold, 28, 12, 1.12);
  mb.cyl(cx, H + 3.6 + 14.2, cz, 0.22, 0.12, H + 3.6 + 19.5, goldDark, 6, false);
  mb.dome(cx, H + 3.6 + 19.5, cz, 0.8, gold, 8, 4);
  // side domes
  for (const [ox, oz] of [[-15, -15], [15, -15], [-15, 15], [15, 15]]) {
    mb.cyl(cx + ox, H + 1.3, cz + oz, 4.6, 4.6, H + 2.6, cream, 16, false);
    mb.dome(cx + ox, H + 2.6, cz + oz, 4.8, gold, 18, 8, 1.1);
  }
  // arched entrance portal facing south (+Z)
  const pz = cz + D / 2;
  mb.box(cx, 8.5, pz + 1.2, 14, 15, 2.4, cream, 0, { topCol: [0.86, 0.82, 0.72] });
  mb.wallPanel(cx, 5.8, pz + 2.43, 7.2, 10.5, 'z', 1, [0.28, 0.17, 0.11], MAT_LIT);
  mb.dome(cx, 16, pz + 1.2, 4.2, gold, 16, 7, 1.15);
  // portal flanking niches
  for (const ox of [-5.2, 5.2]) {
    mb.wallPanel(cx + ox, 7.5, pz + 2.43, 2.6, 6, 'z', 1, [0.22, 0.32, 0.4], MAT_WINDOW);
  }
  addBoxCollider(colliders, cx, pz + 1.2, 7.2, 1.5, 0, 15);
  // four minarets
  for (const [mx, mz] of [[-21, -21], [21, -21], [-21, 21], [21, 21]]) {
    const bx = cx + mx, bz = cz + mz;
    mb.box(bx, 1.2, bz, 5.4, 2.4, 5.4, cream);
    mb.cyl(bx, 2.4, bz, 2.1, 1.75, 30, cream, 12, false);
    // balcony ring
    mb.cyl(bx, 29.5, bz, 3.0, 3.0, 30.6, cream, 12, true);
    mb.cyl(bx, 30.6, bz, 1.5, 1.25, 39.5, cream, 10, false);
    mb.cyl(bx, 39.5, bz, 2.1, 2.1, 40.4, cream, 10, true);
    mb.spire(bx, 40.4, bz, 1.6, 6.2, gold, 8);
    mb.cyl(bx, 46.6, bz, 0.12, 0.08, 49.2, goldDark, 5, false);
    mb.dome(bx, 49.2, bz, 0.55, gold, 8, 4);
    addBoxCollider(colliders, bx, bz, 2.8, 2.8, 0, 30);
  }
  // outer colonnade / arcade around the marble courtyard
  const courtR = 32;
  mb.box(cx, 0.08, cz, 70, 0.16, 70, [0.92, 0.89, 0.82]);
  for (let s = 0; s < 4; s++) {
    for (let k = -3; k <= 3; k++) {
      const off = k * 8.4;
      let px, pz2, w, d;
      if (s === 0) { px = cx + off; pz2 = cz - courtR; w = 0.8; d = 0.8; }
      else if (s === 1) { px = cx + off; pz2 = cz + courtR; w = 0.8; d = 0.8; }
      else if (s === 2) { px = cx - courtR; pz2 = cz + off; w = 0.8; d = 0.8; }
      else { px = cx + courtR; pz2 = cz + off; w = 0.8; d = 0.8; }
      if (s === 1 && Math.abs(k) <= 1) continue; // gate opening on the south side
      mb.cyl(px, 0.16, pz2, 0.5, 0.42, 5.2, cream, 8, false);
    }
  }
  // palms around the courtyard
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const px = cx + Math.cos(a) * 27, pz = cz + Math.sin(a) * 27;
    mb.palm(px, pz, 6.5, [Math.cos(a) * 0.12, Math.sin(a) * 0.12], rng, PAL.trunk, PAL.leaf);
    addBoxCollider(colliders, px, pz, 0.7, 0.7, 0, 5);
  }
  return { x: cx, z: cz, w: W, d: D };
}

function souk(mb, rng, x0, z0, colliders) {
  const { BLOCK } = CITY;
  // cobbled central plaza
  mb.box(x0 + BLOCK / 2, 0.05, z0 + BLOCK / 2, BLOCK - 8, 0.1, BLOCK - 8, [0.72, 0.62, 0.47]);
  // rows of stalls inside the block, leaving the top/bottom perimeter for houses
  const rows = 3;
  const stallCols = [[0.7, 0.6, 0.45], [0.62, 0.52, 0.38]];
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    const zr = z0 + 14 + r * 14;
    for (let c = 0; c < 3; c++) {
      const xr = x0 + 12 + c * 16;
      const awn = PAL.awnings[(idx + 2) % PAL.awnings.length];
      idx++;
      mb.box(xr, 1.0, zr, 7.4, 0.9, 4.2, stallCols[r % 2], 0, { topCol: [0.78, 0.68, 0.5] });
      mb.box(xr, 2.3, zr, 8.4, 0.2, 5.2, awn, 0, { topCol: awn });
      mb.box(xr, 1.5, zr - 1.8, 7.4, 1.4, 0.14, [0.3, 0.22, 0.14]);
      addBoxCollider(colliders, xr, zr, 4.2, 2.7, 0, 2.2);
      // goods: little coloured boxes on the counter
      for (let g = 0; g < 3; g++) {
        const gc = rngPick(rng, PAL.awnings);
        mb.box(xr - 2.4 + g * 2.4, 1.75, zr + 0.4, 1.2, 0.7, 1.0, [gc[0] * 0.9, gc[1] * 0.9, gc[2] * 0.9]);
      }
    }
  }
  // lantern strings across the plaza
  for (const zs of [z0 + 20, z0 + 44]) {
    for (let k = 0; k < 6; k++) {
      const lx = x0 + 10 + k * 9;
      mb.box(lx, 4.9, zs, 0.22, 0.3, 0.22, [0.95, 0.74, 0.22], 0, { mat: MAT_EMISSIVE });
    }
  }
}

function park(mb, rng, x0, z0, colliders) {
  const { BLOCK } = CITY;
  const cx = x0 + BLOCK / 2, cz = z0 + BLOCK / 2;
  mb.box(cx, 0.06, cz, BLOCK - 10, 0.12, BLOCK - 10, [0.52, 0.6, 0.36], 0, { topCol: [0.52, 0.6, 0.36] });
  // path cross
  mb.box(cx, 0.085, cz, BLOCK - 10, 0.05, 3.2, [0.82, 0.76, 0.64]);
  mb.box(cx, 0.085, cz, 3.2, 0.05, BLOCK - 10, [0.82, 0.76, 0.64]);
  // fountain
  mb.cyl(cx, 0.15, cz, 4.6, 4.6, 1.0, [0.82, 0.76, 0.64], 16, false);
  mb.cyl(cx, 1.0, cz, 3.8, 3.8, 1.05, PAL.water, 16, false);
  mb.cyl(cx, 1.0, cz, 0.7, 0.5, 2.6, [0.85, 0.8, 0.7], 8, false);
  mb.dome(cx, 2.6, cz, 1.1, PAL.gold, 10, 5);
  addBoxCollider(colliders, cx, cz, 4.8, 4.8, 0, 2);
  // date palms in a ring + benches
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.2;
    const r = 20 + (i % 2) * 6;
    const px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r;
    mb.palm(px, pz, 6.2 + rng() * 2.6, [Math.cos(a) * 0.14, Math.sin(a) * 0.14], rng, PAL.trunk, rngChance(rng, 0.25) ? PAL.leafDry : PAL.leaf);
    addBoxCollider(colliders, px, pz, 0.6, 0.6, 0, 5);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const px = cx + Math.cos(a) * 9, pz = cz + Math.sin(a) * 9;
    mb.box(px, 0.45, pz, 2.2, 0.45, 0.8, PAL.wood, a);
  }
}

function blockBuildings(mb, rng, L, bx, bz, colliders) {
  const { BLOCK, WALK } = CITY;
  const x0 = L.blockA(bx), z0 = L.blockA(bz);
  const cx = x0 + BLOCK / 2, cz = z0 + BLOCK / 2;
  // sidewalk ring
  for (const [wx, wz, ww, wd] of [[cx, z0 + 1.5, BLOCK, 3], [cx, z0 + BLOCK - 1.5, BLOCK, 3], [x0 + 1.5, cz, 3, BLOCK], [x0 + BLOCK - 1.5, cz, 3, BLOCK]]) {
    mb.box(wx, 0.09, wz, ww, 0.18, wd, PAL.walk);
  }
  // 2×2 lots inside (inner area 52×52 → each lot 26×26, gap in the middle)
  const distC = Math.hypot(bx - 4, bz - 4);
  const centerBoost = 1 + 0.75 * Math.max(0, 1 - distC / 6.5);
  const inner = BLOCK - WALK * 2 - 4; // 52
  for (let lx = 0; lx < 2; lx++) {
    for (let lz = 0; lz < 2; lz++) {
      const lotCx = x0 + WALK + 2 + inner / 4 + lx * (inner / 2);
      const lotCz = z0 + WALK + 2 + inner / 4 + lz * (inner / 2);
      if (rngChance(rng, 0.18)) {
        // pocket courtyard with a palm + low garden wall
        mb.box(lotCx, 0.7, lotCz, 20, 1.4, 20, PAL.sandDark, 0, { topCol: PAL.sand });
        mb.palm(lotCx - 4.5, lotCz - 3.5, 5.6 + rng() * 2, [0.1, 0.06], rng, PAL.trunk, PAL.leaf);
        mb.palm(lotCx + 4.8, lotCz + 2.8, 4.8 + rng() * 2, [-0.08, 0.1], rng, PAL.trunk, rngChance(rng, 0.3) ? PAL.leafDry : PAL.leaf);
        addBoxCollider(colliders, lotCx, lotCz, 10, 10, 0, 1.5);
        continue;
      }
      const w = 15 + rng() * 8.5, d = 15 + rng() * 8.5;
      const px = lotCx + (rng() - 0.5) * 2.4, pz = lotCz + (rng() - 0.5) * 2.4;
      let h = (8.5 + rng() * 11) * centerBoost;
      if (distC < 2.2) h = Math.min(30, h + 6);
      h = Math.min(34, h);
      const col = rngPick(rng, PAL.sandstone);
      building(mb, rng, px, pz, w, d, h, col, colliders, { style: rngChance(rng, 0.22) && h < 12 ? 'gable' : 'flat' });
      // occasional corner tower / roof dome on the taller central buildings
      if (h > 16 && rngChance(rng, 0.35)) {
        mb.dome(px + (w / 2 - 4), h + 0.7, pz - (d / 2 - 4), 3.0, rngChance(rng, 0.6) ? PAL.gold : PAL.plaster[1], 14, 6);
      }
    }
  }
}

function desertOutskirts(mb, rng, L, colliders) {
  // dunes (big flattened domes) + rock outcrops + palm oases outside the walls
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rng() * 0.2;
    const r = L.HALF + 90 + rng() * 380;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const rad = 40 + rng() * 70;
    mb.dome(x, -rad * 0.12, z, rad, [PAL.sand[0] * (0.97 + rng() * 0.05), PAL.sand[1] * (0.97 + rng() * 0.05), PAL.sand[2] * (0.96 + rng() * 0.06)], 14, 5, 0.16 + rng() * 0.1);
  }
  for (let i = 0; i < 90; i++) {
    const a = rng() * Math.PI * 2;
    const r = L.HALF + 35 + rng() * 420;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.abs(x) < 20 && Math.abs(z) > L.HALF && Math.abs(z) < L.HALF + 160) continue; // keep road exits clear
    if (Math.abs(z) < 20 && Math.abs(x) > L.HALF && Math.abs(x) < L.HALF + 160) continue;
    if (rngChance(rng, 0.55)) {
      mb.palm(x, z, 5.5 + rng() * 3.4, [(rng() - 0.5) * 0.3, (rng() - 0.5) * 0.3], rng, PAL.trunk, rngChance(rng, 0.3) ? PAL.leafDry : PAL.leaf);
      addBoxCollider(colliders, x, z, 0.6, 0.6, 0, 4);
    } else {
      const w = 1.4 + rng() * 3.4, h = 1 + rng() * 3.2, d = 1.4 + rng() * 3.2;
      mb.box(x, h / 2, z, w, h, d, rngChance(rng, 0.5) ? PAL.rock : PAL.rockDark, rng() * 3);
      addBoxCollider(colliders, x, z, w / 2, d / 2, 0, h);
    }
  }
  // ring road stubs leading out of the gates
  for (const g of L.gates) {
    // already covered by asphalt quads extending past the walls
    void g;
  }
}

/**
 * Ground plane as a 4m grid with building footprints removed. Roads, sidewalks
 * and plazas are separate geometry above it, so no two coplanar surfaces
 * overlap except the deliberate road/sidewalk stack (2cm apart, resolved by
 * the depth range because the sand no longer competes).
 */
function buildGround(mb, colliders, sandCol) {
  const MIN = -420, MAX = 420, STEP = 6;
  // mark cells covered by colliders (buildings, walls, towers, walls, stalls…)
  const n = (MAX - MIN) / STEP;
  const blocked = new Uint8Array(n * n);
  for (const c of colliders) {
    if (c.y !== 0) continue;
    const x0 = Math.max(0, Math.floor((c.x - c.hw - MIN) / STEP));
    const x1 = Math.min(n - 1, Math.floor((c.x + c.hw - MIN) / STEP));
    const z0 = Math.max(0, Math.floor((c.z - c.hd - MIN) / STEP));
    const z1 = Math.min(n - 1, Math.floor((c.z + c.hd - MIN) / STEP));
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) blocked[cz * n + cx] = 1;
  }
  for (let cz = 0; cz < n; cz++) {
    for (let cx = 0; cx < n; cx++) {
      if (blocked[cz * n + cx]) continue;
      const x0 = MIN + cx * STEP, z0 = MIN + cz * STEP;
      gquad(mb, x0, z0, x0 + STEP, z0 + STEP, 0, sandCol, MAT_LIT);
    }
  }
  // far sand apron (single big quads, well outside the play area, no overlap
  // with the grid: the grid covers ±420, these start at ±420)
  const F = 2400;
  gquad(mb, -F, -F, F, MIN, -0.02, sandCol, MAT_LIT);
  gquad(mb, -F, MAX, F, F, -0.02, sandCol, MAT_LIT);
  gquad(mb, -F, MIN, MIN, MAX, -0.02, sandCol, MAT_LIT);
  gquad(mb, MAX, MIN, F, MAX, -0.02, sandCol, MAT_LIT);
}

function roads(mb, L) {
  const { HALF, GRID, ROAD } = L;
  const W = ROAD / 2;
  const white = [0.93, 0.90, 0.82];
  // asphalt: main grid inside the walls + stubs out through the gate streets
  for (let i = 0; i <= GRID; i++) {
    const c = L.streetC(i);
    const ext = (i === 4) ? 190 : 0;
    gquad(mb, c - W, -HALF - ext, c + W, HALF + ext, 0.03, PAL.asphalt, MAT_ASPHALT);
    gquad(mb, -HALF - ext, c - W, HALF + ext, c + W, 0.03, PAL.asphalt, MAT_ASPHALT);
  }
  // dashed centre lines, kerb lines, zebra crossings
  const nearIntersection = (v) => {
    const k = Math.round((v + HALF - ROAD / 2) / L.CELL);
    return Math.abs(v - L.streetC(Math.max(0, Math.min(GRID, k)))) < W + 1;
  };
  for (let i = 0; i <= GRID; i++) {
    const c = L.streetC(i);
    for (let t = -HALF + 3; t < HALF - 4; t += 10) {
      if (!nearIntersection(t + 2)) {
        gquad(mb, c - 0.16, t, c + 0.16, t + 3.6, 0.07, white, MAT_LIT);
        gquad(mb, t, c - 0.16, t + 3.6, c + 0.16, 0.07, white, MAT_LIT);
      }
    }
    for (const sgn of [-1, 1]) {
      const e0 = c + sgn * (W - 0.28), e1 = c + sgn * (W - 0.06);
      gquad(mb, Math.min(e0, e1), -HALF, Math.max(e0, e1), HALF, 0.065, [0.94, 0.9, 0.8], MAT_LIT);
      gquad(mb, -HALF, Math.min(e0, e1), HALF, Math.max(e0, e1), 0.065, [0.94, 0.9, 0.8], MAT_LIT);
    }
  }
  for (let i = 0; i <= GRID; i++) for (let j = 0; j <= GRID; j++) {
    const cx = L.streetC(i), cz = L.streetC(j);
    for (const [ox, oz] of [[0, -W - 2.6], [0, W + 2.6], [-W - 2.6, 0], [W + 2.6, 0]]) {
      for (let k = -3; k <= 3; k++) {
        if (ox === 0) {
          const x = cx + k * 2.1;
          gquad(mb, x - 0.55, cz + oz - 1.25, x + 0.55, cz + oz + 1.25, 0.072, white, MAT_LIT);
        } else {
          const z = cz + k * 2.1;
          gquad(mb, cx + ox - 1.25, z - 0.55, cx + ox + 1.25, z + 0.55, 0.072, white, MAT_LIT);
        }
      }
    }
  }
}

// ---------------------------------------------------------------- street lamps
/** Lamps along every street edge, alternating sides, with emissive heads. */
function streetLamps(mb, L, colliders, rng) {
  const { HALF, GRID, ROAD } = L;
  const pole = [0.22, 0.23, 0.25];
  const head = [1.0, 0.84, 0.5];
  const off = ROAD / 2 + 1.6;
  const spacing = 44;
  for (let i = 0; i <= GRID; i++) {
    const c = L.streetC(i);
    let k = 0;
    for (let t = -HALF + 22; t <= HALF - 22; t += spacing, k++) {
      // skip lamp positions inside intersections
      const ni = Math.round((t + HALF - ROAD / 2) / L.CELL);
      if (Math.abs(t - L.streetC(Math.max(0, Math.min(GRID, ni)))) < ROAD / 2 + 2) continue;
      const sideX = (k % 2) ? 1 : -1;
      // vertical street lamps (offset in X from street centre)
      const lx = c + sideX * off;
      if (Math.abs(lx) < HALF - 3) {
        lampAt(mb, lx, t, sideX > 0 ? Math.PI : 0, pole, head);
        addBoxCollider(colliders, lx, t, 0.25, 0.25, 0, 7);
      }
      // horizontal street lamps (offset in Z from street centre)
      const sideZ = ((k + 1) % 2) ? 1 : -1;
      const lz = c + sideZ * off;
      if (Math.abs(lz) < HALF - 3) {
        lampAt(mb, t, lz, sideZ > 0 ? -Math.PI / 2 : Math.PI / 2, pole, head);
        addBoxCollider(colliders, t, lz, 0.25, 0.25, 0, 7);
      }
    }
    void rng;
  }
}
function lampAt(mb, x, z, yaw, pole, head) {
  // pole
  mb.box(x, 3.4, z, 0.22, 6.8, 0.22, pole);
  mb.box(x, 0.35, z, 0.5, 0.7, 0.5, pole);
  // arm reaching over the road: local -Z is "toward road"
  const dirX = Math.sin(yaw), dirZ = -Math.cos(yaw);
  // yaw: dirX/dirZ is the unit vector toward the road centre
  const ax = x + dirX * 1.5, az = z + dirZ * 1.5;
  mb.box(ax, 6.85, az, 0.14, 0.14, 0.14, pole);
  mb.box(x + dirX * 0.9, 6.7, z + dirZ * 0.9, 0.12, 0.12, 0.12, pole);
  // lamp head (emissive so it glows at night)
  mb.box(x + dirX * 2.6, 6.55, z + dirZ * 2.6, 0.62, 0.22, 0.62, head, 0, { mat: MAT_EMISSIVE });
}

// ---------------------------------------------------------------- traffic lanes
/** One-way traffic loop lanes (right-hand traffic, like Algeria). */
export function buildTrafficLanes(L) {
  const lanes = [];
  const { HALF, GRID, ROAD } = L;
  const offset = ROAD / 4 - 0.6;
  // Outer ring + a few inner loops; each lane is a closed rectangle of road.
  const specs = [
    { i0: 0, i1: GRID, j0: 0, j1: GRID },
    { i0: 2, i1: 6, j0: 2, j1: 6 },
    { i0: 1, i1: 7, j0: 1, j1: 7 },
  ];
  for (const s of specs) {
    const xW = L.streetC(s.i0) + offset, xE = L.streetC(s.i1) - offset;
    const zN = L.streetC(s.j0) + offset, zS = L.streetC(s.j1) - offset;
    // clockwise loop when viewed from above with +X east, +Z south (driving on the right)
    const pts = [
      [xW, zS], [xW, zN], [xE, zN], [xE, zS],
    ];
    lanes.push({ pts, closed: true, speed: 8 });
  }
  // Ring road outside the walls (big loop)
  const ring = HALF + 34;
  lanes.push({
    pts: [[-ring, ring], [-ring, -ring], [ring, -ring], [ring, ring]],
    closed: true, speed: 13,
  });
  return lanes;
}

// ---------------------------------------------------------------- main builder
export function buildCity(L, seed) {
  const rng = rngFor(seed, 1);
  const mb = new MeshBuilder(200000);
  const colliders = [];
  const chunks = []; // {first, count, minX,maxX,minZ,maxZ,cy,rad}

  const markChunk = () => {
    const first = mb.count;
    return () => {
      // compute bounds from vertices in range
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = 0;
      const d = mb.data;
      for (let v = first; v < mb.count; v++) {
        const o = v * 12;
        const x = d[o], y = d[o + 1], z = d[o + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
        if (y > maxY) maxY = y;
      }
      const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
      const rad = Math.hypot(maxX - minX, maxZ - minZ, maxY) / 2 + 2;
      chunks.push({ first, count: mb.count - first, cx, cy: maxY / 2, cz, rad });
    };
  };

  // 1) ground + desert. The sand plane is NOT one huge quad: it is a fine
  //    grid with rectangular holes cut around building footprints. This
  //    eliminates z-fighting with the road overlay at grazing angles (a 1-texel
  //    depth difference far away is smaller than the float precision of a
  //    3-unit gap) and saves fill-rate under buildings.
  let endChunk = markChunk();
  buildGround(mb, colliders, PAL.sand);
  desertOutskirts(mb, rng, L, colliders);
  endChunk();

  // 2) roads + street lamps (one chunk, always drawn: its radius is the city)
  endChunk = markChunk();
  roads(mb, L);
  streetLamps(mb, L, colliders, rng);
  endChunk();

  // 3) city wall + gatehouses
  endChunk = markChunk();
  cityWall(mb, L, colliders);
  endChunk();

  // 4) prayer ground / plaza around the mosque
  endChunk = markChunk();
  const mcx = L.blockA(4) + L.BLOCK / 2, mcz = L.blockA(4) + L.BLOCK / 2;
  mosque(mb, rng, mcx, mcz, colliders);
  endChunk();

  // 5) blocks in 3×3 super-chunks for frustum culling
  const SUPER = 3;
  for (let sy = 0; sy < SUPER; sy++) {
    for (let sx = 0; sx < SUPER; sx++) {
      endChunk = markChunk();
      for (let bx = sx * 3; bx < sx * 3 + 3; bx++) {
        for (let bz = sy * 3; bz < sy * 3 + 3; bz++) {
          if (bx === L.mosqueBlock.bx && bz === L.mosqueBlock.bz) continue;
          const isSouk = L.soukBlocks.some((s) => s.bx === bx && s.bz === bz);
          const isPark = L.parkBlocks.some((s) => s.bx === bx && s.bz === bz);
          if (isSouk) {
            const x0 = L.blockA(bx), z0 = L.blockA(bz);
            souk(mb, rng, x0, z0, colliders);
            // corner townhouses to enclose the plaza
            for (const [lx, lz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
              const px = x0 + 10 + lx * 44, pz = z0 + (lz ? 56 : 8);
              const w = 12 + rng() * 4, d = 8 + rng() * 3;
              building(mb, rng, px, pz, w, d, 9 + rng() * 4, rngPick(rng, PAL.sandstone), colliders);
            }
          } else if (isPark) {
            park(mb, rng, L.blockA(bx), L.blockA(bz), colliders);
          } else {
            blockBuildings(mb, rng, L, bx, bz, colliders);
          }
        }
      }
      endChunk();
    }
  }

  // 6) lantern markers are separate (dynamic); traffic + simulation data
  const hash = new SpatialHash(32);
  for (const c of colliders) hash.insert(c);

  const world = {
    vertices: mb.data.subarray(0, mb.count * STRIDE),
    vertexCount: mb.count,
    chunks,
    colliders, hash,
    lanes: buildTrafficLanes(L),
    mosque: { x: mcx, z: mcz },
    skyline: buildSkylineFromColliders(colliders),
  };
  return world;
}
