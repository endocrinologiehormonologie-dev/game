// Sahra City Driver — procedural city geometry (pure data; no GL).
// Builds the whole medina into the supplied MeshBuilder and returns the
// metadata the simulation & renderer need: colliders, traffic lanes, check
// points, lantern spots, chunk marks for frustum culling.
//
// Visual vocabulary (v2.2):
//  - Buildings: plaster/stone walls with recessed window openings (reveal
//    jambs + sills + lintels), dark glass panes, ground-floor shopfronts
//    with roller shutters / framed glass, balconies with railings, cornice
//    bands and parapet copings, roof clutter (AC units, tanks, vents).
//  - Streets: raised kerbs + paved sidewalks with tile joints, asphalt with
//    markings, street trees in planters, bollards, bins, benches, signposts,
//    junction traffic lights, street lamps with visible heads.
//  - Materials: plaster/stone (weathering + dirt near ground), paving tiles,
//    asphalt grain, desert sand ripples, foliage, painted metal, shop glass,
//    water with ripples, emissive lamps, and soft contact-shadow blobs.

import {
  MeshBuilder, STRIDE, MAT_LIT, MAT_WINDOW, MAT_ASPHALT, MAT_EMISSIVE,
  MAT_PAVING, MAT_STONE, MAT_SAND, MAT_LEAF, MAT_METAL, MAT_SHOPGLASS,
  MAT_WATER, MAT_BLOB,
} from '../render/mesh.js';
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
    [0.88, 0.80, 0.70], [0.92, 0.86, 0.78],
    // modern muted accents: terracotta, pale ochre, dusty blue-grey, warm white
    [0.80, 0.56, 0.44], [0.87, 0.74, 0.50], [0.76, 0.78, 0.80], [0.96, 0.94, 0.90],
    [0.74, 0.62, 0.54], [0.83, 0.72, 0.62],
  ],
  plaster: [[0.97, 0.94, 0.88], [0.93, 0.87, 0.78], [0.88, 0.80, 0.68], [0.84, 0.78, 0.70]],
  white: [0.96, 0.94, 0.90],
  cream: [0.95, 0.92, 0.83],
  gold: [0.90, 0.70, 0.26],
  goldDark: [0.72, 0.54, 0.18],
  asphalt: [0.215, 0.21, 0.21],
  line: [0.88, 0.86, 0.80],
  walk: [0.80, 0.74, 0.64],
  kerb: [0.70, 0.68, 0.64],
  glass: [0.075, 0.105, 0.155],
  glassBlue: [0.09, 0.14, 0.20],
  door: [0.30, 0.17, 0.10],
  wood: [0.45, 0.30, 0.18],
  woodDark: [0.30, 0.20, 0.12],
  trunk: [0.48, 0.36, 0.23],
  leaf: [0.17, 0.33, 0.13],
  leafDeep: [0.12, 0.27, 0.11],
  leafDry: [0.38, 0.39, 0.19],
  water: [0.28, 0.54, 0.66],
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
  metalDark: [0.20, 0.21, 0.23],
  metalLight: [0.60, 0.62, 0.64],
  shutter: [0.36, 0.40, 0.45],
  unit: [0.74, 0.74, 0.73],
};

// ---------------------------------------------------------------- helpers

/** Horizontal quad with CCW winding seen from above (normal +Y). */
function gquad(mb, x0, z0, x1, z1, y, col, mat, uv) {
  mb.quadUV([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], col, mat || MAT_LIT, uv || null);
}

/** Horizontal surface for materials 5..11 with AO/seed in the UV channel. */
function gquadAO(mb, x0, z0, x1, z1, y, col, mat, ao = 1, seed = 0, aoB) {
  mb.quadAO([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], col, mat, ao, seed, aoB);
}

function addBoxCollider(colliders, x, z, hw, hd, y = 0, h = 12) {
  colliders.push({ x, z, hw, hd, y, h });
}

/** Vertical quad facing +/-X or +/-Z (CCW from outside). */
function vquadAO(mb, x, y, z, w, h, axis, sign, col, mat, ao = 1, seed = 0, aoB) {
  const hw = w / 2, hh = h / 2;
  if (axis === 'z') {
    if (sign > 0) mb.quadAO([x - hw, y - hh, z], [x + hw, y - hh, z], [x + hw, y + hh, z], [x - hw, y + hh, z], col, mat, ao, seed, aoB);
    else mb.quadAO([x + hw, y - hh, z], [x - hw, y - hh, z], [x - hw, y + hh, z], [x + hw, y + hh, z], col, mat, ao, seed, aoB);
  } else {
    if (sign > 0) mb.quadAO([x, y - hh, z + hw], [x, y - hh, z - hw], [x, y + hh, z - hw], [x, y + hh, z + hw], col, mat, ao, seed, aoB);
    else mb.quadAO([x, y - hh, z - hw], [x, y - hh, z + hw], [x, y + hh, z + hw], [x, y + hh, z - hw], col, mat, ao, seed, aoB);
  }
}

/** Axis-aligned shaded box (no rotation): 5 visible faces (skip bottom). */
function abox(mb, cx, y0, cz, w, h, d, col, mat, opts = {}) {
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
  const top = opts.topCol || col;
  // south (+Z), north (-Z), east (+X), west (-X), top (+Y)
  mb.quadAO([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col, mat, opts.ao === undefined ? 1 : opts.ao, opts.seed || 0, opts.aoTop);
  mb.quadAO([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col, mat, opts.ao === undefined ? 1 : opts.ao, opts.seed || 0, opts.aoTop);
  mb.quadAO([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], col, mat, opts.ao === undefined ? 1 : opts.ao, opts.seed || 0, opts.aoTop);
  mb.quadAO([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col, mat, opts.ao === undefined ? 1 : opts.ao, opts.seed || 0, opts.aoTop);
  if (!opts.noTop) mb.quadAO([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top, mat, opts.ao === undefined ? 1 : opts.ao, opts.seed || 0);
}

/** Small cylinder helper (vertical), smooth-ish, for bollards / posts / tree trunks. */
function cylObj(mb, x, y0, z, r0, r1, y1, col, mat, segs = 8, seed = 0, cap = false) {
  const aoB = 0.72;
  for (let j = 0; j < segs; j++) {
    const a0 = (j / segs) * Math.PI * 2, a1 = ((j + 1) / segs) * Math.PI * 2;
    const pA = [x + r0 * Math.cos(a0), y0, z + r0 * Math.sin(a0)];
    const pB = [x + r0 * Math.cos(a1), y0, z + r0 * Math.sin(a1)];
    const pC = [x + r1 * Math.cos(a1), y1, z + r1 * Math.sin(a1)];
    const pD = [x + r1 * Math.cos(a0), y1, z + r1 * Math.sin(a0)];
    mb.quadAO(pA, pB, pC, pD, col, mat, aoB, seed, 1);
    if (cap && r1 > 0.02) mb.quadAO([x, y1, z + 0.0001], pD, pC, [x, y1, z + 0.0001], col, mat, 1, seed);
  }
}

// ---------------------------------------------------------------- building
// A modern/medina hybrid townhouse:
//  - main walls in MAT_STONE (procedural weathering)
//  - one rectangular ring of window openings per floor, recessed with
//    reveal jambs, sills and lintels; dark reflective glass
//  - ground floor: either a shopfront (glass + roller shutter + awning) or
//    a residential door with steps
//  - balconies with railings on some upper floors
//  - cornice band under the roof, parapet coping, roof clutter
function building(mb, rng, x, z, w, d, h, col, colliders, opts = {}) {
  const seed = (rng() * 97) | 0;
  const wallCol = col;
  const trimCol = [Math.min(1, col[0] * 1.08), Math.min(1, col[1] * 1.08), Math.min(1, col[2] * 1.06)];
  const shade = [col[0] * 0.90, col[1] * 0.88, col[2] * 0.85];
  const hw = w / 2, hd = d / 2;
  const H = h;

  // --- main volume walls (5 faces; underside not visible) in MAT_STONE.
  // AO in the UV channel: darker near the ground, full at the top.
  abox(mb, x, 0, z, w, H, d, wallCol, MAT_STONE, { topCol: shade, ao: 0.78, aoTop: 1.0, seed });

  addBoxCollider(colliders, x, z, hw + 0.2, hd + 0.2, 0, H);

  // --- parapet: slightly inset inner lip + coping, reads as a real roof edge
  const parH = 0.85, parT = 0.42;
  const px0 = x - hw - 0.14, px1 = x + hw + 0.14, pz0 = z - hd - 0.14, pz1 = z + hd + 0.14;
  // outer face of the parapet
  vquadAO(mb, x, H + parH / 2, pz1, w + 0.28, parH, 'z', 1, wallCol, MAT_STONE, 0.95, seed);
  vquadAO(mb, x, H + parH / 2, pz0, w + 0.28, parH, 'z', -1, wallCol, MAT_STONE, 0.95, seed);
  vquadAO(mb, px1, H + parH / 2, z, d + 0.28, parH, 'x', 1, wallCol, MAT_STONE, 0.95, seed);
  vquadAO(mb, px0, H + parH / 2, z, d + 0.28, parH, 'x', -1, wallCol, MAT_STONE, 0.95, seed);
  // coping cap (light stone) on top of the parapet walls
  const copY = H + parH + 0.09;
  const copCol = [Math.min(1, col[0] * 1.05 + 0.04), Math.min(1, col[1] * 1.05 + 0.04), Math.min(1, col[2] * 1.05 + 0.04)];
  // coping cap strips (thin slabs over the parapet walls, front + top only)
  const capY = H + parH;
  const cx0 = px0 - 0.1, cx1 = px1 + 0.1, cz0 = pz0 - 0.1, cz1 = pz1 + 0.1, capT = 0.44;
  // top strips
  gquadAO(mb, cx0, cz1 - capT, cx1, cz1, capY + 0.16, copCol, MAT_STONE, 1, seed + 1);
  gquadAO(mb, cx0, cz0, cx1, cz0 + capT, capY + 0.16, copCol, MAT_STONE, 1, seed + 1);
  gquadAO(mb, cx0, cz0 + capT, cx0 + capT, cz1 - capT, capY + 0.16, copCol, MAT_STONE, 1, seed + 1);
  gquadAO(mb, cx1 - capT, cz0 + capT, cx1, cz1 - capT, capY + 0.16, copCol, MAT_STONE, 1, seed + 1);
  // outer edges of the cap
  vquadAO(mb, x, capY + 0.08, cz1, w + 0.5, 0.16, 'z', 1, copCol, MAT_STONE, 1, seed + 1);
  vquadAO(mb, x, capY + 0.08, cz0, w + 0.5, 0.16, 'z', -1, copCol, MAT_STONE, 1, seed + 1);
  vquadAO(mb, cx1, capY + 0.08, z, d + 0.5, 0.16, 'x', 1, copCol, MAT_STONE, 1, seed + 1);
  vquadAO(mb, cx0, capY + 0.08, z, d + 0.5, 0.16, 'x', -1, copCol, MAT_STONE, 1, seed + 1);
  // roof deck (darker bitumen-grey) inside the parapet
  gquadAO(mb, px0 + parT, pz0 + parT, px1 - parT, pz1 - parT, H + 0.02, [0.42, 0.40, 0.38], MAT_PAVING, 0.92, seed + 2);
  void copY;

  // --- cornice: projecting band under the parapet with a shadow line
  const corY = H - 0.22;
  const corCol = trimCol;
  abox(mb, x, corY, z, w + 0.5, 0.32, d + 0.5, corCol, MAT_STONE, { seed: seed + 3, noTop: false });

  // --- facade grids
  const floorH = 3.15, firstY = 3.45;
  const floors = Math.max(1, Math.floor((H - firstY - 0.35) / floorH));
  const bay = 4.6;
  const colsZ = Math.max(1, Math.floor((w - 1.8) / bay));
  const colsX = Math.max(1, Math.floor((d - 1.8) / bay));
  const winW = 1.25, winH = 1.62;

  // helper: one window on a solid wall plane (axis 'z' faces ±Z, sign ±1).
  // The wall volume is solid, so depth is implied: glass proud of the plane,
  // a projecting sill slab (top + front) below and a flush lintel band above,
  // plus thin dark reveal strips on the sides.
  const windowOn = (axis, sign, pos, off, y) => {
    const halfW = winW / 2, halfH = winH / 2;
    const gl = 0.03;
    if (axis === 'z') {
      vquadAO(mb, off, y, pos + sign * gl, winW, winH, 'z', sign, PAL.glassBlue, MAT_WINDOW, 1.0, seed);
      // projecting sill slab (top face; catches sunlight as a bright edge)
      const sy = y - halfH - 0.15, sw = winW + 0.4, sz0 = pos + sign * 0.02, sz1 = pos + sign * 0.28;
      mb.quadAO([off - sw / 2, sy + 0.14, sz1], [off + sw / 2, sy + 0.14, sz1], [off + sw / 2, sy + 0.14, sz0], [off - sw / 2, sy + 0.14, sz0], trimCol, MAT_STONE, 1, seed);
    } else {
      vquadAO(mb, pos + sign * gl, y, off, winW, winH, 'x', sign, PAL.glassBlue, MAT_WINDOW, 1.0, seed);
      const sy = y - halfH - 0.15, sw = winW + 0.4, sx0 = pos + sign * 0.02, sx1 = pos + sign * 0.28;
      mb.quadAO([sx0, sy + 0.14, off + sw / 2], [sx0, sy + 0.14, off - sw / 2], [sx1, sy + 0.14, off - sw / 2], [sx1, sy + 0.14, off + sw / 2], trimCol, MAT_STONE, 1, seed);
    }
  };

  for (let f = 0; f < floors; f++) {
    const y = firstY + f * floorH;
    for (let c = 0; c < colsZ; c++) {
      const off = x + (c - (colsZ - 1) / 2) * bay;
      windowOn('z', 1, z + hd, off, y);
      windowOn('z', -1, z - hd, off, y);
    }
    for (let c = 0; c < colsX; c++) {
      const off = z + (c - (colsX - 1) / 2) * bay;
      windowOn('x', 1, x + hw, off, y);
      windowOn('x', -1, x - hw, off, y);
    }
    // balcony on ~30% of upper floors, on a street-facing side
    if (f >= 0 && rngChance(rng, 0.15)) {
      const bSide = rngPick(rng, [0, 1, 2, 3]);
      const bw = Math.min(w, d) * 0.42;
      const by = y - winH / 2 - 0.25;
      const depth = 0.95;
      const bcol = [trimCol[0] * 0.96, trimCol[1] * 0.96, trimCol[2] * 0.96];
      const railCol = PAL.metalDark;
      if (bSide === 0 || bSide === 1) {
        const sz = bSide === 0 ? 1 : -1;
        const zz = z + sz * (hd + depth / 2);
        abox(mb, x, by, zz, bw + 0.3, 0.16, depth, bcol, MAT_STONE, { seed: seed + 7 });
        // railing: metal panel + top bar (reads as a railing at street distance)
        const rz = z + sz * (hd + depth - 0.05);
        vquadAO(mb, x, by + 0.60, rz, bw + 0.3, 0.86, 'z', sz, [railCol[0] * 1.5, railCol[1] * 1.5, railCol[2] * 1.5], MAT_METAL, 1, seed);
        abox(mb, x, by + 1.04, rz, bw + 0.34, 0.07, 0.10, railCol, MAT_METAL, { seed: seed });
        for (const ss of [-1, 1]) {
          vquadAO(mb, x + ss * (bw / 2 + 0.15), by + 0.60, z + sz * (hd + depth / 2), depth, 0.86, 'x', ss, [railCol[0] * 1.5, railCol[1] * 1.5, railCol[2] * 1.5], MAT_METAL, 1, seed);
        }
      } else {
        const sx = bSide === 2 ? 1 : -1;
        const xx = x + sx * (hw + depth / 2);
        abox(mb, xx, by, z, depth, 0.16, bw + 0.3, bcol, MAT_STONE, { seed: seed + 7 });
        const rx = x + sx * (hw + depth - 0.05);
        vquadAO(mb, rx, by + 0.60, z, bw + 0.3, 0.86, 'x', sx, [railCol[0] * 1.5, railCol[1] * 1.5, railCol[2] * 1.5], MAT_METAL, 1, seed);
        abox(mb, rx, by + 1.04, z, 0.10, 0.07, bw + 0.34, railCol, MAT_METAL, { seed: seed });
        for (const ss of [-1, 1]) {
          vquadAO(mb, x + sx * (hw + depth / 2), by + 0.60, z + ss * (bw / 2 + 0.15), depth, 0.86, 'z', ss, [railCol[0] * 1.5, railCol[1] * 1.5, railCol[2] * 1.5], MAT_METAL, 1, seed);
        }
      }
    }
  }

  // --- ground floor: small high windows on the non-shop faces (fills the ground floor)
  for (let c = 0; c < colsZ; c++) {
    const off = x + (c - (colsZ - 1) / 2) * bay;
    vquadAO(mb, off, 2.25, z + hd + 0.03, 0.95, 1.0, 'z', 1, PAL.glassBlue, MAT_WINDOW, 1.0, seed);
    vquadAO(mb, off, 2.25, z - hd - 0.03, 0.95, 1.0, 'z', -1, PAL.glassBlue, MAT_WINDOW, 1.0, seed);
  }
  for (let c = 0; c < colsX; c++) {
    const off = z + (c - (colsX - 1) / 2) * bay;
    vquadAO(mb, x + hw + 0.03, 2.25, off, 0.95, 1.0, 'x', 1, PAL.glassBlue, MAT_WINDOW, 1.0, seed);
    vquadAO(mb, x - hw - 0.03, 2.25, off, 0.95, 1.0, 'x', -1, PAL.glassBlue, MAT_WINDOW, 1.0, seed);
  }

  // --- ground floor: shopfront or door
  const isShop = opts.shop !== undefined ? opts.shop : rngChance(rng, 0.5);
  const gfH = 3.1;
  if (isShop) {
    // Shopfront on one street-facing side: glass display + frame + shutter + sign + awning
    const side = opts.doorSide !== undefined ? opts.doorSide : rngPick(rng, [0, 1, 2, 3]);
    const span = Math.min((side < 2 ? w : d) * 0.62, 6.2);
    const awn = rngPick(rng, PAL.awnings);
    const glassCol = [0.10, 0.13, 0.17];
    const frameCol = [0.16, 0.17, 0.19];
    const addShop = (axis, sign, pos, off) => {
      const out = 0.025;
      if (axis === 'z') {
        // glass panel
        vquadAO(mb, off, 1.55, pos + sign * out, span, 2.35, 'z', sign, glassCol, MAT_SHOPGLASS, 1.0, seed + 11);
        // frame bars as thin flush strips (metal material reads with specular)
        vquadAO(mb, off, 0.34, pos + sign * 0.05, span + 0.2, 0.14, 'z', sign, frameCol, MAT_METAL, 1, seed);
        vquadAO(mb, off, 2.74, pos + sign * 0.05, span + 0.2, 0.18, 'z', sign, frameCol, MAT_METAL, 1, seed);
        vquadAO(mb, off, 1.54, pos + sign * 0.05, 0.09, 2.3, 'z', sign, frameCol, MAT_METAL, 1, seed);
        // sign band above
        abox(mb, off, 2.98, pos + sign * 0.10, span + 0.7, 0.52, 0.16, rngPick(rng, PAL.awnings), MAT_LIT, { seed });
        // awning over the shop
        abox(mb, off, 3.45, pos + sign * 0.72, span + 0.9, 0.10, 1.45, awn, MAT_LIT, { seed });
        // roller shutter box at the top
        abox(mb, off, 2.62, pos + sign * 0.13, span, 0.26, 0.20, PAL.shutter, MAT_METAL, { seed });
      } else {
        vquadAO(mb, pos + sign * out, 1.55, off, span, 2.35, 'x', sign, glassCol, MAT_SHOPGLASS, 1.0, seed + 11);
        vquadAO(mb, pos + sign * 0.05, 0.34, off, span + 0.2, 0.14, 'x', sign, frameCol, MAT_METAL, 1, seed);
        vquadAO(mb, pos + sign * 0.05, 2.74, off, span + 0.2, 0.18, 'x', sign, frameCol, MAT_METAL, 1, seed);
        vquadAO(mb, pos + sign * 0.05, 1.54, off, 0.09, 2.3, 'x', sign, frameCol, MAT_METAL, 1, seed);
        abox(mb, pos + sign * 0.10, 2.98, off, 0.16, 0.52, span + 0.7, rngPick(rng, PAL.awnings), MAT_LIT, { seed });
        abox(mb, pos + sign * 0.72, 3.45, off, 1.45, 0.10, span + 0.9, awn, MAT_LIT, { seed });
        abox(mb, pos + sign * 0.13, 2.62, off, 0.20, 0.26, span, PAL.shutter, MAT_METAL, { seed });
      }
    };
    if (side === 0) addShop('z', 1, z + hd, x);
    else if (side === 1) addShop('z', -1, z - hd, x);
    else if (side === 2) addShop('x', 1, x + hw, z);
    else addShop('x', -1, x - hw, z);
  } else {
    // Residential door with frame, step and lintel
    const side = opts.doorSide !== undefined ? opts.doorSide : rngPick(rng, [0, 1, 2, 3]);
    const dOff = (rng() - 0.5) * Math.max(0, (side < 2 ? w : d) - 4.5);
    const doorCol = rngChance(rng, 0.5) ? PAL.door : PAL.woodDark;
    if (side === 0) doorAt(mb, x + dOff, z + hd, 'z', 1);
    else if (side === 1) doorAt(mb, x + dOff, z - hd, 'z', -1);
    else if (side === 2) doorAt(mb, z + dOff, x + hw, 'x', 1);
    else doorAt(mb, z + dOff, x - hw, 'x', -1);
    function doorAt(mb2, off, pos, axis, sign) {
      const out = 0.03;
      const dw = 1.5, dh = 2.5;
      if (axis === 'z') {
        vquadAO(mb2, off, dh / 2 + 0.04, pos + sign * out, dw, dh, 'z', sign, doorCol, MAT_LIT, 1, 0);
        // stone door surround (flush trim strips) + doorstep
        vquadAO(mb2, off - dw / 2 - 0.14, (dh + 0.34) / 2, pos + sign * 0.04, 0.28, dh + 0.34, 'z', sign, trimCol, MAT_STONE, 1, seed);
        vquadAO(mb2, off + dw / 2 + 0.14, (dh + 0.34) / 2, pos + sign * 0.04, 0.28, dh + 0.34, 'z', sign, trimCol, MAT_STONE, 1, seed);
        vquadAO(mb2, off, dh + 0.30, pos + sign * 0.04, dw + 0.6, 0.3, 'z', sign, trimCol, MAT_STONE, 1, seed);
        abox(mb2, off, 0, pos + sign * 0.36, dw + 0.7, 0.16, 0.72, PAL.kerb, MAT_PAVING, { seed });
      } else {
        vquadAO(mb2, pos + sign * out, dh / 2 + 0.04, off, dw, dh, 'x', sign, doorCol, MAT_LIT, 1, 0);
        vquadAO(mb2, pos + sign * 0.04, (dh + 0.34) / 2, off - dw / 2 - 0.14, 0.28, dh + 0.34, 'x', sign, trimCol, MAT_STONE, 1, seed);
        vquadAO(mb2, pos + sign * 0.04, (dh + 0.34) / 2, off + dw / 2 + 0.14, 0.28, dh + 0.34, 'x', sign, trimCol, MAT_STONE, 1, seed);
        vquadAO(mb2, pos + sign * 0.04, dh + 0.30, off, dw + 0.6, 0.3, 'x', sign, trimCol, MAT_STONE, 1, seed);
        abox(mb2, pos + sign * 0.36, 0, off, 0.72, 0.16, dw + 0.7, PAL.kerb, MAT_PAVING, { seed });
      }
    }
  }
  // add tiny uplight sconces by the door for night detail on some buildings
  if (rngChance(rng, 0.4)) {
    const side = rngPick(rng, [0, 1, 2, 3]);
    if (side === 0) abox(mb, x + hw * 0.55, 2.7, z + hd + 0.12, 0.16, 0.22, 0.16, [1.0, 0.84, 0.5], MAT_EMISSIVE);
    else if (side === 1) abox(mb, x - hw * 0.55, 2.7, z - hd - 0.12, 0.16, 0.22, 0.16, [1.0, 0.84, 0.5], MAT_EMISSIVE);
    else if (side === 2) abox(mb, x + hw + 0.12, 2.7, z + hd * 0.55, 0.16, 0.22, 0.16, [1.0, 0.84, 0.5], MAT_EMISSIVE);
    else abox(mb, x - hw - 0.12, 2.7, z - hd * 0.55, 0.16, 0.22, 0.16, [1.0, 0.84, 0.5], MAT_EMISSIVE);
  }

  // --- roof clutter: AC condensers, water tanks, vent pipes, small dish
  const clutterN = rngChance(rng, 0.65) ? 1 : 0;
  for (let k = 0; k < clutterN; k++) {
    const rx = x + (rng() - 0.5) * Math.max(1, w - 5);
    const rz = z + (rng() - 0.5) * Math.max(1, d - 5);
    const kind = rng();
    if (kind < 0.42) {
      // AC condenser unit with fan grille on top
      abox(mb, rx, H + 0.02, rz, 1.15, 0.95, 0.90, PAL.unit, MAT_METAL, { seed, topCol: [0.30, 0.31, 0.33] });
    } else if (kind < 0.62) {
      // rooftop water tank
      abox(mb, rx, H + 0.02, rz, 1.8, 0.14, 1.8, PAL.kerb, MAT_PAVING, { seed });
      cylObj(mb, rx, H + 0.16, rz, 0.92, 0.92, H + 2.0, [0.33, 0.35, 0.39], MAT_METAL, 9, seed, true);
    } else if (kind < 0.8) {
      // solar water heater (tilted collector panel on a frame)
      mb.quadAO([rx - 0.75, H + 0.7, rz - 0.5], [rx + 0.75, H + 0.7, rz - 0.5], [rx + 0.75, H + 1.35, rz + 0.25], [rx - 0.75, H + 1.35, rz + 0.25], [0.10, 0.16, 0.26], MAT_SHOPGLASS, 1, seed);
    } else {
      // vent / chimney stack
      abox(mb, rx, H + 0.02, rz, 0.55, 1.35, 0.55, [0.66, 0.62, 0.57], MAT_STONE, { seed });
      abox(mb, rx, H + 1.37, rz, 0.72, 0.12, 0.72, [0.40, 0.38, 0.36], MAT_STONE, { seed });
    }
  }
  // small satellite dish on some roofs
  if (rngChance(rng, 0.35)) {
    const rx = x + (rng() - 0.5) * Math.max(1, w - 4);
    const rz = z + (rng() - 0.5) * Math.max(1, d - 4);
    abox(mb, rx, H + 0.02, rz, 0.10, 0.9, 0.10, PAL.metalDark, MAT_METAL, { seed });
    mb.quadAO([rx - 0.42, H + 0.95, rz], [rx + 0.42, H + 0.95, rz], [rx + 0.3, H + 1.4, rz - 0.22], [rx - 0.3, H + 1.4, rz - 0.22], [0.84, 0.84, 0.86], MAT_METAL, 1, seed);
  }
}

/** Gable roof variant for low houses (kept for style variety). */
function gableRoof(mb, x, y, z, w, d, h, col, alongX) {
  const hw = w / 2, hd = d / 2;
  if (alongX) {
    const a = [x - hw, y, z - hd], b = [x + hw, y, z - hd], c = [x + hw, y, z + hd], e = [x - hw, y, z + hd];
    const r1 = [x - hw, y + h, z], r2 = [x + hw, y + h, z];
    mb.quadAO(a, b, r2, r1, col, MAT_STONE, 0.85, 3);
    mb.quadAO(c, e, r1, r2, col, MAT_STONE, 0.85, 3);
    mb.tri(b, c, r2, [0, 0.5, 0.5], col, MAT_STONE);
    mb.tri(e, a, r1, [-0.2, 0.5, -0.5], col, MAT_STONE);
  } else {
    const a = [x - hw, y, z - hd], b = [x + hw, y, z - hd], c = [x + hw, y, z + hd], e = [x - hw, y, z + hd];
    const r1 = [x, y + h, z - hd], r2 = [x, y + h, z + hd];
    mb.tri(a, b, r1, [-0.5, 0.5, -0.2], col, MAT_STONE);
    mb.quadAO(b, c, r2, r1, col, MAT_STONE, 0.85, 3);
    mb.tri(c, e, r2, [0.5, 0.5, 0.2], col, MAT_STONE);
    mb.quadAO(e, a, r1, r2, col, MAT_STONE, 0.85, 3);
  }
}

// ---------------------------------------------------------------- city wall
function cityWall(mb, L, colliders) {
  const { HALF } = L;
  const t = CITY.WALL_T, h = CITY.WALL_H + 2.2;
  const wallCol = PAL.wall, dark = PAL.wallDark;
  const gateHalf = 13;
  const gatePos = L.streetC(4);
  const segs = [];
  for (let side = 0; side < 4; side++) {
    const a0 = -HALF, a1 = gatePos - gateHalf, b0 = gatePos + gateHalf, b1 = HALF;
    segs.push({ side, from: a0, to: a1 }, { side, from: b0, to: b1 });
  }
  for (const s of segs) {
    const len = s.to - s.from, mid = (s.from + s.to) / 2;
    const seed = 40 + s.side;
    if (s.side === 0) {
      abox(mb, mid, 0, -HALF + t / 2, len, h, t, wallCol, MAT_STONE, { topCol: dark, ao: 0.8, aoTop: 1, seed });
      // merlons
      for (let k = -len / 2 + 2; k < len / 2 - 1; k += 8) abox(mb, mid + k, h, -HALF + 0.5, 2.2, 1.0, 1.0, dark, MAT_STONE, { seed });
      addBoxCollider(colliders, mid, -HALF + t / 2, len / 2, t / 2 + 0.2, 0, h);
    } else if (s.side === 1) {
      abox(mb, mid, 0, HALF - t / 2, len, h, t, wallCol, MAT_STONE, { topCol: dark, ao: 0.8, aoTop: 1, seed });
      for (let k = -len / 2 + 2; k < len / 2 - 1; k += 8) abox(mb, mid + k, h, HALF - 0.5, 2.2, 1.0, 1.0, dark, MAT_STONE, { seed });
      addBoxCollider(colliders, mid, HALF - t / 2, len / 2, t / 2 + 0.2, 0, h);
    } else if (s.side === 2) {
      abox(mb, -HALF + t / 2, 0, mid, t, h, len, wallCol, MAT_STONE, { topCol: dark, ao: 0.8, aoTop: 1, seed });
      for (let k = -len / 2 + 2; k < len / 2 - 1; k += 8) abox(mb, -HALF + 0.5, h, mid + k, 1.0, 1.0, 2.2, dark, MAT_STONE, { seed });
      addBoxCollider(colliders, -HALF + t / 2, mid, t / 2 + 0.2, len / 2, 0, h);
    } else {
      abox(mb, HALF - t / 2, 0, mid, t, h, len, wallCol, MAT_STONE, { topCol: dark, ao: 0.8, aoTop: 1, seed });
      for (let k = -len / 2 + 2; k < len / 2 - 1; k += 8) abox(mb, HALF - 0.5, h, mid + k, 1.0, 1.0, 2.2, dark, MAT_STONE, { seed });
      addBoxCollider(colliders, HALF - t / 2, mid, t / 2 + 0.2, len / 2, 0, h);
    }
  }
  // Corner towers
  for (const [cx, cz] of [[-HALF, -HALF], [HALF, -HALF], [-HALF, HALF], [HALF, HALF]]) {
    abox(mb, cx, 0, cz, 10, 24, 10, wallCol, MAT_STONE, { topCol: dark, ao: 0.82, aoTop: 1, seed: 55 });
    abox(mb, cx, 24, cz, 11, 0.8, 11, dark, MAT_STONE, { seed: 55 });
    mb.dome(cx, 24.8, cz, 4.4, PAL.gold, 14, 6);
    addBoxCollider(colliders, cx, cz, 5, 5, 0, 24);
  }
  // Gatehouses with arched opening and twin towers
  for (const g of L.gates) {
    const along = g.side === 'north' || g.side === 'south';
    const sx = along ? 1 : 0, sz = along ? 0 : 1;
    const px = g.x, pz = g.z;
    for (const off of [-gateHalf - 1.5, gateHalf + 1.5]) {
      const x = px + sx * off, z = pz + sz * off;
      const w = along ? 5 : 9, d = along ? 9 : 5;
      abox(mb, x, 0, z, w, 20, d, PAL.plaster[0], MAT_STONE, { topCol: dark, ao: 0.82, aoTop: 1, seed: 60 });
      abox(mb, x, 20, z, w + 1, 0.8, d + 1, dark, MAT_STONE, { seed: 60 });
      mb.dome(x, 20.8, z, 3.2, PAL.gold, 12, 6);
      addBoxCollider(colliders, x, z, w / 2, d / 2, 0, 20);
    }
    const lintelW = along ? gateHalf * 2 + 6 : 9, lintelD = along ? 9 : gateHalf * 2 + 6;
    abox(mb, px, 17.5, pz, lintelW, 8.5, lintelD, PAL.plaster[0], MAT_STONE, { topCol: dark, ao: 0.85, aoTop: 1, seed: 61 });
    abox(mb, px, 25.5, pz, lintelW + 1.2, 1.0, lintelD + 1.2, dark, MAT_STONE, { seed: 61 });
    for (let c = -2; c <= 2; c++) {
      const off = c * (along ? gateHalf * 0.75 : gateHalf * 0.75);
      abox(mb, px + sx * off, 26.5, pz + sz * off, along ? 3.2 : lintelW, 1.6, along ? lintelD : 3.2, dark, MAT_STONE, { seed: 61 });
    }
    // hanging banner (teal with emissive trim)
    const bx = px + (along ? 0 : (g.side === 'east' ? -4.6 : 4.6));
    const bz = pz + (along ? (g.side === 'south' ? -4.6 : 4.6) : 0);
    const bsign = g.side === 'south' || g.side === 'east' ? -1 : 1;
    if (along) vquadAO(mb, bx, 14, bz, 5, 7, 'x', bsign, PAL.teal, MAT_LIT);
    else vquadAO(mb, bx, 14, bz, 5, 7, 'z', bsign, PAL.teal, MAT_LIT);
  }
}

// ---------------------------------------------------------------- mosque
function mosque(mb, rng, cx, cz, colliders) {
  const cream = PAL.cream, gold = PAL.gold, goldDark = PAL.goldDark;
  const W = 44, H = 13, D = 44;
  // marble courtyard paving
  gquadAO(mb, cx - 35, cz - 35, cx + 35, cz + 35, 0.06, [0.88, 0.84, 0.76], MAT_PAVING, 1, 7);
  // plinth
  abox(mb, cx, 0, cz, W + 6, 0.7, D + 6, PAL.walk, MAT_STONE, { seed: 71, ao: 0.85 });
  // prayer hall
  abox(mb, cx, 0, cz, W, H, D, cream, MAT_STONE, { topCol: [0.9, 0.86, 0.76], ao: 0.8, aoTop: 1, seed: 72 });
  abox(mb, cx, H, cz, W + 1, 0.9, D + 1, cream, MAT_STONE, { seed: 72 });
  addBoxCollider(colliders, cx, cz, W / 2 + 0.3, D / 2 + 0.3, 0, H + 14);
  // main dome on a drum
  mb.cyl(cx, H + 1.3, cz, 12.5, 12.5, H + 3.6, cream, 24, false);
  mb.dome(cx, H + 3.6, cz, 12.8, gold, 28, 12, 1.12);
  mb.cyl(cx, H + 3.6 + 14.2, cz, 0.22, 0.12, H + 3.6 + 19.5, goldDark, 6, false);
  mb.dome(cx, H + 3.6 + 19.5, cz, 0.8, gold, 8, 4);
  for (const [ox, oz] of [[-15, -15], [15, -15], [-15, 15], [15, 15]]) {
    mb.cyl(cx + ox, H + 1.3, cz + oz, 4.6, 4.6, H + 2.6, cream, 16, false);
    mb.dome(cx + ox, H + 2.6, cz + oz, 4.8, gold, 18, 8, 1.1);
  }
  // arched entrance portal facing south (+Z)
  const pz = cz + D / 2;
  abox(mb, cx, 0, pz + 1.2, 14, 15, 2.4, cream, MAT_STONE, { topCol: [0.86, 0.82, 0.72], seed: 73 });
  // pointed arch: dark recess with stone surround
  vquadAO(mb, cx, 5.2, pz + 2.44, 6.6, 9.2, 'z', 1, [0.20, 0.13, 0.09], MAT_LIT);
  abox(mb, cx, 9.6, pz + 2.6, 8.4, 0.5, 0.3, [gold[0] * 0.92, gold[1] * 0.92, gold[2] * 0.92], MAT_METAL);
  mb.dome(cx, 16, pz + 1.2, 4.2, gold, 16, 7, 1.15);
  for (const ox of [-5.2, 5.2]) {
    vquadAO(mb, cx + ox, 7.5, pz + 2.44, 2.6, 6, 'z', 1, PAL.glassBlue, MAT_WINDOW);
  }
  addBoxCollider(colliders, cx, pz + 1.2, 7.2, 1.5, 0, 15);
  // tall arched windows along the prayer hall sides
  for (let k = -2; k <= 2; k++) {
    vquadAO(mb, cx + k * 8, 7.2, cz + D / 2 + 0.03, 2.2, 6.4, 'z', 1, PAL.glassBlue, MAT_WINDOW);
    vquadAO(mb, cx + k * 8, 7.2, cz - D / 2 - 0.03, 2.2, 6.4, 'z', -1, PAL.glassBlue, MAT_WINDOW);
    vquadAO(mb, cx + W / 2 + 0.03, 7.2, cz + k * 8, 2.2, 6.4, 'x', 1, PAL.glassBlue, MAT_WINDOW);
    vquadAO(mb, cx - W / 2 - 0.03, 7.2, cz + k * 8, 2.2, 6.4, 'x', -1, PAL.glassBlue, MAT_WINDOW);
  }
  // four minarets
  for (const [mx, mz] of [[-21, -21], [21, -21], [-21, 21], [21, 21]]) {
    const bx = cx + mx, bz = cz + mz;
    abox(mb, bx, 0, bz, 5.4, 2.4, 5.4, cream, MAT_STONE, { seed: 74 });
    mb.cyl(bx, 2.4, bz, 2.1, 1.75, 30, cream, 12, false);
    mb.cyl(bx, 29.5, bz, 3.0, 3.0, 30.6, cream, 12, true);
    mb.cyl(bx, 30.6, bz, 1.5, 1.25, 39.5, cream, 10, false);
    mb.cyl(bx, 39.5, bz, 2.1, 2.1, 40.4, cream, 10, true);
    mb.spire(bx, 40.4, bz, 1.6, 6.2, gold, 8);
    mb.cyl(bx, 46.6, bz, 0.12, 0.08, 49.2, goldDark, 5, false);
    mb.dome(bx, 49.2, bz, 0.55, gold, 8, 4);
    addBoxCollider(colliders, bx, bz, 2.8, 2.8, 0, 30);
  }
  // outer colonnade
  const courtR = 32;
  for (let s = 0; s < 4; s++) {
    for (let k = -3; k <= 3; k++) {
      const off = k * 8.4;
      let px, pz2;
      if (s === 0) { px = cx + off; pz2 = cz - courtR; }
      else if (s === 1) { px = cx + off; pz2 = cz + courtR; }
      else if (s === 2) { px = cx - courtR; pz2 = cz + off; }
      else { px = cx + courtR; pz2 = cz + off; }
      if (s === 1 && Math.abs(k) <= 1) continue;
      cylObj(mb, px, 0.06, pz2, 0.5, 0.42, 5.2, cream, MAT_STONE, 10, 75, true);
      // capital
      abox(mb, px, 5.2, pz2, 1.2, 0.24, 1.2, cream, MAT_STONE, { seed: 75 });
    }
  }
  // palms around the courtyard
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const px = cx + Math.cos(a) * 27, pz = cz + Math.sin(a) * 27;
    palm(mb, px, pz, 6.5 + rng() * 1.5, [Math.cos(a) * 0.12, Math.sin(a) * 0.12], rng, PAL.trunk, PAL.leaf, colliders);
  }
  return { x: cx, z: cz, w: W, d: D };
}

// ---------------------------------------------------------------- trees
/** Palm tree with segmented trunk, leaf material and frond fan. */
function palm(mb, x, z, height, lean, rng, trunkCol, leafCol, colliders) {
  const segs = 3;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs;
    const r0 = 0.30 * (1 - t0 * 0.45), r1 = 0.30 * (1 - t1 * 0.45);
    const px = x + lean[0] * t0 * t0 * height, pz = z + lean[1] * t0 * t0 * height;
    cylObj(mb, px, t0 * height, pz, r0, r1, t1 * height, [trunkCol[0] * (0.9 + 0.2 * t0), trunkCol[1] * (0.9 + 0.2 * t0), trunkCol[2]], MAT_STONE, 5, i + 1);
  }
  const topX = x + lean[0] * height, topZ = z + lean[1] * height;
  const fronds = 10 + Math.floor(rng() * 3);
  const frondCol = (k) => [leafCol[0] * (0.82 + k * 0.32), leafCol[1] * (0.82 + k * 0.34), leafCol[2] * (0.8 + k * 0.22)];
  // leaf quad writer: fixed "leaf" normal (mostly up, tilted outward) so both
  // faces of the blade shade identically (no stripey look)
  const leafQuad = (a, b, c, d, nrm, col, ao) => {
    const U = ao, V = 3;
    for (const p of [a, b, c, a, c, d]) {
      mb.pushVert(p[0], p[1], p[2], nrm[0], nrm[1], nrm[2], col[0], col[1], col[2], U, V, MAT_LEAF);
    }
  };
  for (let i = 0; i < fronds; i++) {
    const yaw = (i / fronds) * Math.PI * 2 + rng() * 0.35;
    const len = 3.0 + rng() * 1.5;
    const droop = 1.05 + rng() * 0.5;
    const rise = 0.55 + rng() * 0.35;
    const dx = Math.cos(yaw), dz = Math.sin(yaw);
    const sx = -dz, sz = dx; // lateral vector
    const lc = frondCol(rng());
    // blade spine: base (hugging the crown) → rising mid → drooping tip
    const pts = [];
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      const r = len * t;
      const y = height + 0.12 + rise * Math.sin(t * Math.PI * 0.8) - t * t * len * droop * 0.62;
      pts.push({ c: [topX + dx * r, y, topZ + dz * r], w: 0.42 * Math.sin(Math.min(1, t * 1.5) * Math.PI * 0.5) + 0.05 });
    }
    for (let k = 0; k < 3; k++) {
      const a = pts[k], b = pts[k + 1];
      const aL = [a.c[0] - sx * a.w, a.c[1] - 0.05, a.c[2] - sz * a.w];
      const aR = [a.c[0] + sx * a.w, a.c[1] - 0.05, a.c[2] + sz * a.w];
      const bL = [b.c[0] - sx * b.w, b.c[1] - 0.05, b.c[2] - sz * b.w];
      const bR = [b.c[0] + sx * b.w, b.c[1] - 0.05, b.c[2] + sz * b.w];
      // leaf normal: up + slight outward lean, same on front and back faces
      const nl = Math.hypot(dx * 0.45, 1, dz * 0.45);
      const nrm = [dx * 0.45 / nl, 1 / nl, dz * 0.45 / nl];
      leafQuad(aL, aR, bR, bL, nrm, lc, 1.0);
      // back face: reverse winding with the same normal (so it shades the same)
      leafQuad(aR, aL, bL, bR, nrm, [lc[0] * 0.86, lc[1] * 0.88, lc[2] * 0.84], 0.92);
    }
    if (i === 0) sphere(mb, topX, height + 0.02, topZ, 0.42, [leafCol[0] * 0.72, leafCol[1] * 0.74, leafCol[2] * 0.66], MAT_LEAF, 5, 2);
  }
  if (colliders) addBoxCollider(colliders, x, z, 0.55, 0.55, 0, 5);
}

/** Round street tree: trunk + layered leaf cluster (leaf material). */
function tree(mb, x, z, h, rng, colliders) {
  const th = h * 0.42;
  cylObj(mb, x, 0, z, 0.20, 0.14, th, PAL.trunk, MAT_STONE, 6, 2);
  const leaf = rngChance(rng, 0.25) ? PAL.leafDry : PAL.leaf;
  const blobs = 3;
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + rng() * 0.6;
    const rr = 0.55 + rng() * 0.5;
    const bx = x + Math.cos(a) * rr * 0.75, bz = z + Math.sin(a) * rr * 0.75;
    const by = th + 0.75 + rng() * (h - th) * 0.5;
    const rad = 0.9 + rng() * 0.55;
    sphere(mb, bx, by, bz, rad, [leaf[0] * (0.82 + rng() * 0.4), leaf[1] * (0.82 + rng() * 0.4), leaf[2] * (0.8 + rng() * 0.3)], MAT_LEAF, 6, 3);
  }
  if (colliders) addBoxCollider(colliders, x, z, 0.4, 0.4, 0, 4);
}

/** Smooth-shaded leaf-ball sphere (spherical normals → round canopy, segs × rings). */
function sphere(mb, cx, cy, cz, r, col, mat, segs, rings) {
  const P = (a, b) => {
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    return [cx + r * ca * cb, cy + r * sa, cz + r * ca * sb, ca * cb, sa, ca * sb];
  };
  const tri = (p, q, rr) => {
    mb.pushVert(p[0], p[1], p[2], p[3], p[4], p[5], col[0], col[1], col[2], 0.95, 3, mat);
    mb.pushVert(q[0], q[1], q[2], q[3], q[4], q[5], col[0], col[1], col[2], 0.95, 3, mat);
    mb.pushVert(rr[0], rr[1], rr[2], rr[3], rr[4], rr[5], col[0], col[1], col[2], 0.95, 3, mat);
  };
  for (let i = 0; i < rings; i++) {
    const a0 = (i / rings) * Math.PI - Math.PI / 2, a1 = ((i + 1) / rings) * Math.PI - Math.PI / 2;
    for (let j = 0; j < segs; j++) {
      const b0 = (j / segs) * Math.PI * 2, b1 = ((j + 1) / segs) * Math.PI * 2;
      const p00 = P(a0, b0), p01 = P(a0, b1), p11 = P(a1, b1), p10 = P(a1, b0);
      if (i === 0) tri(p01, p11, p10);
      else if (i === rings - 1) tri(p00, p01, p11);
      else { tri(p00, p01, p11); tri(p00, p11, p10); }
    }
  }
}

// ---------------------------------------------------------------- souk
function souk(mb, rng, x0, z0, colliders, L, bx, bz) {
  const { BLOCK } = CITY;
  const cx = x0 + BLOCK / 2, cz = z0 + BLOCK / 2;
  // cobbled plaza
  gquadAO(mb, x0 + 5, z0 + 5, x0 + BLOCK - 5, z0 + BLOCK - 5, 0.1, [0.70, 0.60, 0.46], MAT_PAVING, 1, 12);
  // perimeter sidewalks
  sidewalkRing(mb, L, bx, bz);
  // rows of stalls with striped awnings and goods
  const rows = 3;
  const stallCols = [[0.70, 0.60, 0.45], [0.62, 0.52, 0.38]];
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    const zr = z0 + 16 + r * 13;
    for (let c = 0; c < 3; c++) {
      const xr = x0 + 13 + c * 15;
      const awn = PAL.awnings[(idx + 2) % PAL.awnings.length];
      const awn2 = PAL.awnings[(idx + 3) % PAL.awnings.length];
      idx++;
      abox(mb, xr, 0.1, zr, 7.0, 0.95, 4.0, stallCols[r % 2], MAT_STONE, { seed: 20 + idx });
      // counter top
      abox(mb, xr, 1.0, zr + 0.4, 7.0, 0.1, 4.2, [0.78, 0.68, 0.5], MAT_STONE, { seed: 20 + idx });
      // striped awning (alternating colour panels on a gentle slope)
      for (let s = 0; s < 4; s++) {
        const sc = (s % 2) ? awn : awn2;
        abox(mb, xr - 3.3 + s * 2.2, 2.45 + (s % 2) * 0.06, zr, 2.2, 0.12, 5.4, sc, MAT_LIT, { seed: idx });
      }
      // posts
      for (const px of [-3.7, 3.7]) for (const pz of [-2.5, 2.5]) {
        abox(mb, xr + px, 0.1, zr + pz, 0.10, 2.5, 0.10, PAL.metalDark, MAT_METAL, { seed: idx });
      }
      addBoxCollider(colliders, xr, zr, 4.0, 2.7, 0, 2.2);
      for (let g = 0; g < 3; g++) {
        const gc = rngPick(rng, PAL.awnings);
        abox(mb, xr - 2.2 + g * 2.2, 1.1, zr + 0.7, 1.1, 0.6, 0.9, [gc[0] * 0.9, gc[1] * 0.9, gc[2] * 0.9], MAT_LIT, { seed: g });
      }
    }
  }
  // hanging lantern strings across the plaza (emissive bulbs + wire)
  for (const zs of [z0 + 22, z0 + 44]) {
    abox(mb, cx, 4.9, zs, BLOCK - 16, 0.04, 0.04, PAL.metalDark, MAT_METAL);
    for (let k = 0; k < 7; k++) {
      const lx = x0 + 11 + k * 7.2;
      abox(mb, lx, 4.55, zs, 0.24, 0.34, 0.24, [0.98, 0.76, 0.24], MAT_EMISSIVE);
    }
  }
  // corner townhouses to enclose the plaza
  for (const [lx, lz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const px = x0 + 10 + lx * 44, pz = z0 + (lz ? 56 : 8);
    const w = 12 + rng() * 4, d = 8 + rng() * 3;
    building(mb, rng, px, pz, w, d, 9 + rng() * 4, rngPick(rng, PAL.sandstone), colliders, { shop: true, doorSide: lz ? 1 : 0 });
  }
}

// ---------------------------------------------------------------- park
function park(mb, rng, x0, z0, colliders, L, bx, bz) {
  const { BLOCK } = CITY;
  const cx = x0 + BLOCK / 2, cz = z0 + BLOCK / 2;
  sidewalkRing(mb, L, bx, bz);
  // lawn
  gquadAO(mb, x0 + 8, z0 + 8, x0 + BLOCK - 8, z0 + BLOCK - 8, 0.1, [0.42, 0.55, 0.30], MAT_SAND, 1, 4);
  // paved cross paths
  gquadAO(mb, x0 + 8, cz - 2.0, x0 + BLOCK - 8, cz + 2.0, 0.115, [0.82, 0.76, 0.64], MAT_PAVING, 1, 5);
  gquadAO(mb, cx - 2.0, z0 + 8, cx + 2.0, z0 + BLOCK - 8, 0.115, [0.82, 0.76, 0.64], MAT_PAVING, 1, 5);
  // fountain: stone basin, water, central jet column and gold cap
  mb.cyl(cx, 0.1, cz, 4.8, 4.8, 1.0, [0.84, 0.78, 0.66], 20, true);
  mb.cyl(cx, 1.0, cz, 4.1, 4.1, 1.06, PAL.water, 20, false);
  // water surface as MAT_WATER quads (animated in shader)
  gquadAO(mb, cx - 3.9, cz - 3.9, cx + 3.9, cz + 3.9, 1.08, PAL.water, MAT_WATER, 1, 2);
  cylObj(mb, cx, 1.0, cz, 0.75, 0.55, 2.6, [0.85, 0.8, 0.7], MAT_STONE, 10, 3, true);
  mb.dome(cx, 2.6, cz, 1.1, PAL.gold, 12, 6);
  addBoxCollider(colliders, cx, cz, 4.8, 4.8, 0, 2);
  // trees ring + benches + bollards
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.2;
    const r = 20 + (i % 2) * 6;
    const px = cx + Math.cos(a) * r, pz = cz + Math.sin(a) * r;
    if (i % 3 === 0) palm(mb, px, pz, 6.2 + rng() * 2.6, [Math.cos(a) * 0.14, Math.sin(a) * 0.14], rng, PAL.trunk, rngChance(rng, 0.25) ? PAL.leafDry : PAL.leaf, colliders);
    else tree(mb, px, pz, 4.8 + rng() * 2.0, rng, colliders);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const px = cx + Math.cos(a) * 9, pz = cz + Math.sin(a) * 9;
    bench(mb, px, pz, a + Math.PI / 2);
  }
}

// ---------------------------------------------------------------- street furniture
function bench(mb, x, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (lx, lz) => [x + lx * c - lz * s, z + lx * s + lz * c];
  const slatCol = PAL.wood, frame = PAL.metalDark;
  for (let k = -1; k <= 1; k++) {
    const p = P(0, k * 0.18);
    abox(mb, p[0], 0.42, p[1], 2.0, 0.06, 0.15, slatCol, MAT_LIT, { seed: k });
  }
  for (const k of [-0.9, 0.9]) {
    const p = P(k, 0);
    abox(mb, p[0], 0.02, p[1], 0.08, 0.42, 0.62, frame, MAT_METAL, { seed: 1 });
  }
  const back = P(0, -0.34);
  for (let k = 0; k < 3; k++) {
    abox(mb, back[0], 0.52 + k * 0.18, back[1], 2.0, 0.12, 0.06, slatCol, MAT_LIT, { seed: k });
  }
}

function bollard(mb, x, z) {
  cylObj(mb, x, 0, z, 0.11, 0.10, 0.82, PAL.metalDark, MAT_METAL, 7, 4);
  abox(mb, x, 0.78, z, 0.24, 0.08, 0.24, [0.9, 0.78, 0.3], MAT_METAL);
}

function trashBin(mb, x, z) {
  cylObj(mb, x, 0, z, 0.26, 0.30, 0.86, [0.22, 0.30, 0.24], MAT_METAL, 8, 2);
  abox(mb, x, 0.86, z, 0.62, 0.08, 0.62, PAL.metalDark, MAT_METAL);
}

function signpost(mb, x, z) {
  cylObj(mb, x, 0, z, 0.045, 0.04, 2.6, PAL.metalLight, MAT_METAL, 6, 1);
  abox(mb, x, 2.45, z, 0.62, 0.36, 0.04, [0.12, 0.36, 0.62], MAT_METAL);
  abox(mb, x, 2.45, z + 0.025, 0.5, 0.06, 0.02, [0.92, 0.92, 0.92], MAT_LIT);
}

/** Sidewalk ring + kerb around one block (paving material with tile joints). */
function sidewalkRing(mb, L, bx, bz) {
  const { BLOCK, WALK } = CITY;
  const x0 = L.blockA(bx), z0 = L.blockA(bz);
  const W = WALK;
  const kerbW = 0.22, kerbH = 0.17, walkH = 0.14;
  // 4 paved strips (top surfaces, tile grid)
  const y = walkH;
  gquadAO(mb, x0, z0, x0 + BLOCK, z0 + W, y, PAL.walk, MAT_PAVING, 1, bx * 7 + bz);
  gquadAO(mb, x0, z0 + BLOCK - W, x0 + BLOCK, z0 + BLOCK, y, PAL.walk, MAT_PAVING, 1, bx * 7 + bz);
  gquadAO(mb, x0, z0 + W, x0 + W, z0 + BLOCK - W, y, PAL.walk, MAT_PAVING, 1, bx * 7 + bz);
  gquadAO(mb, x0 + BLOCK - W, z0 + W, x0 + BLOCK, z0 + BLOCK - W, y, PAL.walk, MAT_PAVING, 1, bx * 7 + bz);
  // kerb faces around the outside (stone-grey, a raised lip against the asphalt)
  const kc = PAL.kerb;
  const K = (x, z, w, d, y0, h) => abox(mb, x, y0, z, w, h, d, kc, MAT_PAVING, { seed: 9, noTop: true });
  // outer edges of the block (facing the road), 4 sides
  K(x0 + BLOCK / 2, z0 + kerbW / 2, BLOCK, kerbW, 0, kerbH);                      // north face
  K(x0 + BLOCK / 2, z0 + BLOCK - kerbW / 2, BLOCK, kerbW, 0, kerbH);              // south
  K(x0 + kerbW / 2, z0 + BLOCK / 2, kerbW, BLOCK, 0, kerbH);                      // west
  K(x0 + BLOCK - kerbW / 2, z0 + BLOCK / 2, kerbW, BLOCK, 0, kerbH);              // east
  // top inner edge step from kerb height to paving height (kerb cap)
  gquadAO(mb, x0, z0, x0 + BLOCK, z0 + kerbW, kerbH, kc, MAT_PAVING, 1, 9);
  gquadAO(mb, x0, z0 + BLOCK - kerbW, x0 + BLOCK, z0 + BLOCK, kerbH, kc, MAT_PAVING, 1, 9);
  gquadAO(mb, x0, z0 + kerbW, x0 + kerbW, z0 + BLOCK - kerbW, kerbH, kc, MAT_PAVING, 1, 9);
  gquadAO(mb, x0 + BLOCK - kerbW, z0 + kerbW, x0 + BLOCK, z0 + BLOCK - kerbW, kerbH, kc, MAT_PAVING, 1, 9);
  // vertical step between kerb cap and paving
  vquadAO(mb, x0 + BLOCK / 2, kerbH / 2 - 0.005, z0 + kerbW, BLOCK, kerbH, 'z', 1, kc, MAT_STONE, 0.7, 9);
  vquadAO(mb, x0 + BLOCK / 2, kerbH / 2 - 0.005, z0 + BLOCK - kerbW, BLOCK, kerbH, 'z', -1, kc, MAT_STONE, 0.7, 9);
  vquadAO(mb, x0 + kerbW, kerbH / 2 - 0.005, z0 + BLOCK / 2, kerbH, BLOCK, 'x', 1, kc, MAT_STONE, 0.7, 9);
  vquadAO(mb, x0 + BLOCK - kerbW, kerbH / 2 - 0.005, z0 + BLOCK / 2, kerbH, BLOCK, 'x', -1, kc, MAT_STONE, 0.7, 9);
}

/** Street trees + furniture along the sidewalks of a block. */
function blockFurniture(mb, rng, L, bx, bz, colliders) {
  const { BLOCK, WALK } = CITY;
  const x0 = L.blockA(bx), z0 = L.blockA(bz);
  const inset = WALK / 2 + 0.3;
  // trees on the perimeter every ~16 m, avoiding block corners
  const perim = [];
  for (let t = 14; t <= BLOCK - 14; t += 26) {
    // keep the middle of each edge clear (pedestrian crossing / lot corridor)
    if (Math.abs(t - BLOCK / 2) < 5) continue;
    perim.push([x0 + t, z0 + inset], [x0 + t, z0 + BLOCK - inset], [x0 + inset, z0 + t], [x0 + BLOCK - inset, z0 + t]);
  }
  for (const [tx, tz] of perim) {
    if (!rngChance(rng, 0.55)) continue;
    const kind = rng();
    if (kind < 0.45) palm(mb, tx, tz, 5.4 + rng() * 2.2, [(rng() - 0.5) * 0.16, (rng() - 0.5) * 0.16], rng, PAL.trunk, rngChance(rng, 0.3) ? PAL.leafDry : PAL.leaf, colliders);
    else tree(mb, tx, tz, 4.2 + rng() * 1.8, rng, colliders);
  }
  // occasional bollards at corners and bins / benches / signs
  for (const [cxx, czz] of [[x0 + 1.2, z0 + 1.2], [x0 + BLOCK - 1.2, z0 + 1.2], [x0 + 1.2, z0 + BLOCK - 1.2], [x0 + BLOCK - 1.2, z0 + BLOCK - 1.2]]) {
    if (rngChance(rng, 0.5)) bollard(mb, cxx, czz);
  }
  if (rngChance(rng, 0.6)) trashBin(mb, x0 + BLOCK / 2 + 6, z0 + inset);
  if (rngChance(rng, 0.4)) signpost(mb, x0 + inset + 4, z0 + BLOCK / 2 - 8);
  if (rngChance(rng, 0.35)) bench(mb, x0 + BLOCK / 2 - 8, z0 + BLOCK - inset, 0);
}

// ---------------------------------------------------------------- blocks
function blockBuildings(mb, rng, L, bx, bz, colliders) {
  const { BLOCK, WALK } = CITY;
  const x0 = L.blockA(bx), z0 = L.blockA(bz);
  const cx = x0 + BLOCK / 2, cz = z0 + BLOCK / 2;
  sidewalkRing(mb, L, bx, bz);
  const distC = Math.hypot(bx - 4, bz - 4);
  const centerBoost = 1 + 0.75 * Math.max(0, 1 - distC / 6.5);
  const inner = BLOCK - WALK * 2 - 4;
  for (let lx = 0; lx < 2; lx++) {
    for (let lz = 0; lz < 2; lz++) {
      const lotCx = x0 + WALK + 2 + inner / 4 + lx * (inner / 2);
      const lotCz = z0 + WALK + 2 + inner / 4 + lz * (inner / 2);
      if (rngChance(rng, 0.16)) {
        // pocket courtyard with a palm + low garden wall
        abox(mb, lotCx, 0, lotCz, 20, 1.25, 20, PAL.sandDark, MAT_STONE, { topCol: PAL.sand, seed: 30 });
        gquadAO(mb, lotCx - 9.4, lotCz - 9.4, lotCx + 9.4, lotCz + 9.4, 1.28, [0.44, 0.5, 0.3], MAT_SAND, 1, 8);
        // courtyard palms: no collider — the courtyard wall collider already blocks the lot
        palm(mb, lotCx - 4.5, lotCz - 3.5, 5.6 + rng() * 2, [0.1, 0.06], rng, PAL.trunk, PAL.leaf, null);
        palm(mb, lotCx + 4.8, lotCz + 2.8, 4.8 + rng() * 2, [-0.08, 0.1], rng, PAL.trunk, rngChance(rng, 0.3) ? PAL.leafDry : PAL.leaf, null);
        addBoxCollider(colliders, lotCx, lotCz, 10, 10, 0, 1.5);
        continue;
      }
      const w = 15 + rng() * 8.5, d = 15 + rng() * 8.5;
      const px = lotCx + (rng() - 0.5) * 2.4, pz = lotCz + (rng() - 0.5) * 2.4;
      let h = (9.5 + rng() * 12) * centerBoost;
      if (distC < 2.2) h = Math.min(30, h + 6);
      h = Math.min(34, h);
      const col = rngPick(rng, PAL.sandstone);
      building(mb, rng, px, pz, w, d, h, col, colliders, { });
      if (h > 16 && rngChance(rng, 0.35)) {
        mb.dome(px + (w / 2 - 4), h + 0.9, pz - (d / 2 - 4), 3.0, rngChance(rng, 0.6) ? PAL.gold : PAL.plaster[1], 14, 6);
      }
    }
  }
  blockFurniture(mb, rng, L, bx, bz, colliders);
}

// ---------------------------------------------------------------- outskirts
function desertOutskirts(mb, rng, L, colliders) {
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
    if (Math.abs(x) < 20 && Math.abs(z) > L.HALF && Math.abs(z) < L.HALF + 160) continue;
    if (Math.abs(z) < 20 && Math.abs(x) > L.HALF && Math.abs(x) < L.HALF + 160) continue;
    if (rngChance(rng, 0.55)) {
      palm(mb, x, z, 5.5 + rng() * 3.4, [(rng() - 0.5) * 0.3, (rng() - 0.5) * 0.3], rng, PAL.trunk, rngChance(rng, 0.3) ? PAL.leafDry : PAL.leaf, colliders);
    } else {
      const w = 1.4 + rng() * 3.4, h = 1 + rng() * 3.2, d = 1.4 + rng() * 3.2;
      abox(mb, x, 0, z, w, h, d, rngChance(rng, 0.5) ? PAL.rock : PAL.rockDark, MAT_STONE, { seed: 5 });
      addBoxCollider(colliders, x, z, w / 2, d / 2, 0, h);
    }
  }
}

// ---------------------------------------------------------------- ground + roads
function buildGround(mb, colliders, sandCol) {
  const MIN = -420, MAX = 420, STEP = 10;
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
      gquadAO(mb, x0, z0, x0 + STEP, z0 + STEP, 0, sandCol, MAT_SAND, 1, 0);
    }
  }
  const F = 2400;
  gquadAO(mb, -F, -F, F, MIN, -0.02, sandCol, MAT_SAND, 1, 0);
  gquadAO(mb, -F, MAX, F, F, -0.02, sandCol, MAT_SAND, 1, 0);
  gquadAO(mb, -F, MIN, MIN, MAX, -0.02, sandCol, MAT_SAND, 1, 0);
  gquadAO(mb, MAX, MIN, F, MAX, -0.02, sandCol, MAT_SAND, 1, 0);
}

/** Asphalt streets, lane paint, stops, crossings, and a raised central median strip. */
function roads(mb, L) {
  const { HALF, GRID, ROAD } = L;
  const W = ROAD / 2;
  const white = [0.92, 0.89, 0.82];
  const yellow = [0.92, 0.74, 0.22];
  for (let i = 0; i <= GRID; i++) {
    const c = L.streetC(i);
    const ext = (i === 4) ? 190 : 0;
    gquadAO(mb, c - W, -HALF - ext, c + W, HALF + ext, 0.03, PAL.asphalt, MAT_ASPHALT, 1, i);
    gquadAO(mb, -HALF - ext, c - W, HALF + ext, c + W, 0.03, PAL.asphalt, MAT_ASPHALT, 1, i + 20);
  }
  const nearIntersection = (v) => {
    const k = Math.round((v + HALF - ROAD / 2) / L.CELL);
    return Math.abs(v - L.streetC(Math.max(0, Math.min(GRID, k)))) < W + 1;
  };
  // Lane markings: broken centre line, solid edge lines, double-yellow on avenues
  for (let i = 0; i <= GRID; i++) {
    const c = L.streetC(i);
    for (let t = -HALF + 3; t < HALF - 4; t += 10) {
      if (!nearIntersection(t + 2)) {
        gquad(mb, c - 0.16, t, c + 0.16, t + 3.6, 0.07, white, MAT_LIT);
        gquad(mb, t, c - 0.16, t + 3.6, c + 0.16, 0.07, white, MAT_LIT);
      }
    }
    // centre double-yellow on the central avenue (i=4) and the cross avenue
    const isAvenue = i === 4;
    if (isAvenue) {
      for (let t = -HALF + 3; t < HALF - 4; t += 4) {
        if (nearIntersection(t + 2)) continue;
        gquad(mb, c - 0.42, t, c - 0.28, t + 2.2, 0.075, yellow, MAT_LIT);
        gquad(mb, c + 0.28, t, c + 0.42, t + 2.2, 0.075, yellow, MAT_LIT);
        gquad(mb, t, c - 0.42, t + 2.2, c - 0.28, 0.075, yellow, MAT_LIT);
        gquad(mb, t, c + 0.28, t +2.2, c + 0.42, 0.075, yellow, MAT_LIT);
      }
    }
    for (const sgn of [-1, 1]) {
      const e0 = c + sgn * (W - 0.34), e1 = c + sgn * (W - 0.16);
      gquad(mb, Math.min(e0, e1), -HALF, Math.max(e0, e1), HALF, 0.065, [0.93, 0.9, 0.8], MAT_LIT);
      gquad(mb, -HALF, Math.min(e0, e1), HALF, Math.max(e0, e1), 0.065, [0.93, 0.9, 0.8], MAT_LIT);
    }
  }
  // Intersections: zebra crossings on all four arms + stop bars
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
    // stop lines just inside each arm
    gquad(mb, cx - W + 0.4, cz - W - 0.6, cx - 0.3, cz - W - 0.3, 0.073, white, MAT_LIT);
    gquad(mb, cx + 0.3, cz + W + 0.3, cx + W - 0.4, cz + W + 0.6, 0.073, white, MAT_LIT);
    gquad(mb, cx - W - 0.6, cz + 0.3, cx - W - 0.3, cz + W - 0.4, 0.073, white, MAT_LIT);
    gquad(mb, cx + W + 0.3, cz - W + 0.4, cx + W + 0.6, cz - 0.3, 0.073, white, MAT_LIT);
  }
}

// ---------------------------------------------------------------- street lights + signals
function streetLamps(mb, L, colliders, rng) {
  const { HALF, GRID, ROAD } = L;
  const pole = PAL.metalDark;
  const head = [1.0, 0.86, 0.56];
  const off = ROAD / 2 + 1.4;
  const spacing = 48;
  for (let i = 0; i <= GRID; i++) {
    const c = L.streetC(i);
    let k = 0;
    for (let t = -HALF + 22; t <= HALF - 22; t += spacing, k++) {
      const ni = Math.round((t + HALF - ROAD / 2) / L.CELL);
      if (Math.abs(t - L.streetC(Math.max(0, Math.min(GRID, ni)))) < ROAD / 2 + 4) continue;
      const sideX = (k % 2) ? 1 : -1;
      const lx = c + sideX * off;
      if (Math.abs(lx) < HALF - 3) {
        lampAt(mb, lx, t, sideX > 0 ? Math.PI : 0, pole, head);
        addBoxCollider(colliders, lx, t, 0.25, 0.25, 0, 7);
      }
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
  // tapered pole + base collar
  cylObj(mb, x, 0, z, 0.15, 0.09, 7.0, pole, MAT_METAL, 5, 1);
  abox(mb, x, 0, z, 0.40, 0.5, 0.40, pole, MAT_METAL);
  const dirX = Math.sin(yaw), dirZ = -Math.cos(yaw);
  // arm reaching over the road (two segments) + hood + emissive lens
  abox(mb, x + dirX * 0.9, 6.78, z + dirZ * 0.9, 0.10 + Math.abs(dirX) * 1.7, 0.10, 0.10 + Math.abs(dirZ) * 1.7, pole, MAT_METAL);
  abox(mb, x + dirX * 1.8, 6.56, z + dirZ * 1.8, 0.10 + Math.abs(dirX) * 1.3, 0.10, 0.10 + Math.abs(dirZ) * 1.3, pole, MAT_METAL);
  abox(mb, x + dirX * 2.55, 6.42, z + dirZ * 2.55, 0.70, 0.14, 0.70, pole, MAT_METAL);
  mb.quadAO([x + dirX * 2.55 - 0.26, 6.33, z + dirZ * 2.55 + 0.26], [x + dirX * 2.55 + 0.26, 6.33, z + dirZ * 2.55 + 0.26], [x + dirX * 2.55 + 0.26, 6.33, z + dirZ * 2.55 - 0.26], [x + dirX * 2.55 - 0.26, 6.33, z + dirZ * 2.55 - 0.26], head, MAT_EMISSIVE);
}

/** Traffic signals at every other intersection (3-light head on a post). */
function trafficSignals(mb, L, colliders) {
  const { GRID, ROAD } = L;
  const W = ROAD / 2;
  for (let i = 0; i <= GRID; i++) for (let j = 0; j <= GRID; j++) {
    if ((i + j) % 2 !== 0) continue;
    const cx = L.streetC(i), cz = L.streetC(j);
    for (const [sx, sz] of [[1, 1], [-1, -1]]) {
      const px = cx + sx * (W + 1.2), pz = cz + sz * (W + 1.2);
      cylObj(mb, px, 0, pz, 0.09, 0.075, 4.6, PAL.metalDark, MAT_METAL, 5, 3);
      abox(mb, px, 3.4, pz, 0.42, 1.24, 0.42, [0.12, 0.13, 0.14], MAT_METAL);
      // three lenses facing the approach
      const lx = px + sx * 0.23, lz = pz + sz * 0.23;
      const lens = (y, col, emissive) => {
        if (emissive) abox(mb, lx, y, lz, 0.18, 0.22, 0.18, col, MAT_EMISSIVE);
        else abox(mb, lx, y, lz, 0.18, 0.22, 0.18, col, MAT_METAL);
      };
      lens(4.36, [1.0, 0.16, 0.10], true);
      lens(4.02, [0.15, 0.12, 0.05], false);
      lens(3.68, [0.10, 0.5, 0.22], true);
      addBoxCollider(colliders, px, pz, 0.2, 0.2, 0, 4.6);
    }
  }
}

// ---------------------------------------------------------------- traffic lanes
export function buildTrafficLanes(L) {
  const lanes = [];
  const { HALF, GRID, ROAD } = L;
  const offset = ROAD / 4 - 0.6;
  const specs = [
    { i0: 0, i1: GRID, j0: 0, j1: GRID },
    { i0: 2, i1: 6, j0: 2, j1: 6 },
    { i0: 1, i1: 7, j0: 1, j1: 7 },
  ];
  for (const s of specs) {
    const xW = L.streetC(s.i0) + offset, xE = L.streetC(s.i1) - offset;
    const zN = L.streetC(s.j0) + offset, zS = L.streetC(s.j1) - offset;
    lanes.push({ pts: [[xW, zS], [xW, zN], [xE, zN], [xE, zS]], closed: true, speed: 8 });
  }
  const ring = HALF + 34;
  lanes.push({ pts: [[-ring, ring], [-ring, -ring], [ring, -ring], [ring, ring]], closed: true, speed: 13 });
  return lanes;
}

// ---------------------------------------------------------------- main builder
export function buildCity(L, seed) {
  const rng = rngFor(seed, 1);
  const mb = new MeshBuilder(200000);
  const colliders = [];
  const chunks = [];

  const markChunk = () => {
    const first = mb.count;
    return () => {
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

  // 1) ground + desert
  let endChunk = markChunk();
  buildGround(mb, colliders, PAL.sand);
  desertOutskirts(mb, rng, L, colliders);
  endChunk();

  // 2) roads + street lamps + signals
  endChunk = markChunk();
  roads(mb, L);
  streetLamps(mb, L, colliders, rng);
  endChunk();

  // 3) city wall + gatehouses
  endChunk = markChunk();
  cityWall(mb, L, colliders);
  trafficSignals(mb, L, colliders);
  endChunk();

  // 4) mosque
  endChunk = markChunk();
  const mcx = L.blockA(4) + L.BLOCK / 2, mcz = L.blockA(4) + L.BLOCK / 2;
  mosque(mb, rng, mcx, mcz, colliders);
  endChunk();

  // 5) blocks in 3×3 super-chunks
  const SUPER = 3;
  for (let sy = 0; sy < SUPER; sy++) {
    for (let sx = 0; sx < SUPER; sx++) {
      endChunk = markChunk();
      for (let bx = sx * 3; bx < sx * 3 + 3; bx++) {
        for (let bz = sy * 3; bz < sy * 3 + 3; bz++) {
          if (bx === L.mosqueBlock.bx && bz === L.mosqueBlock.bz) continue;
          const isSouk = L.soukBlocks.some((s) => s.bx === bx && s.bz === bz);
          const isPark = L.parkBlocks.some((s) => s.bx === bx && s.bz === bz);
          if (isSouk) souk(mb, rng, L.blockA(bx), L.blockA(bz), colliders, L, bx, bz);
          else if (isPark) park(mb, rng, L.blockA(bx), L.blockA(bz), colliders, L, bx, bz);
          else blockBuildings(mb, rng, L, bx, bz, colliders);
        }
      }
      endChunk();
    }
  }

  const hash = new SpatialHash(32);
  for (const c of colliders) hash.insert(c);

  return {
    vertices: mb.data.subarray(0, mb.count * STRIDE),
    vertexCount: mb.count,
    chunks,
    colliders, hash,
    lanes: buildTrafficLanes(L),
    mosque: { x: mcx, z: mcz },
    skyline: buildSkylineFromColliders(colliders),
  };
}
