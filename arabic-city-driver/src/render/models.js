// Sahra City Driver — dynamic / procedural models.
// Vehicle models are built from boxes into an indexed MeshBuilder.

import { MeshBuilder, MAT_LIT, MAT_EMISSIVE } from './mesh.js';
import { rngFor, rngRange, rngPick } from '../core/rng.js';

/**
 * Build a car model (front = -Z, right = +X).
 * opts: { color, taxi, suv, sports }
 * Returns { vertices, indices, wheels:[{x,y,z,r,w}] }
 */
export function buildCarModel(opts = {}) {
  const color = opts.color || [0.75, 0.16, 0.12];
  const mb = new MeshBuilder(4096);
  const glass = [0.10, 0.14, 0.20];
  const dark = [0.08, 0.08, 0.09];
  const trim = [0.16, 0.16, 0.17];
  const lightF = [1.0, 0.95, 0.72];
  const lightR = [0.9, 0.12, 0.1];
  const roofCol = opts.taxi ? [0.95, 0.86, 0.35] : color;
  const suv = !!opts.suv;
  const w = suv ? 1.98 : 1.84;
  const len = suv ? 4.5 : 4.25;
  const bodyH = suv ? 0.78 : 0.62;
  const ground = suv ? 0.34 : 0.26;
  const wheelR = suv ? 0.40 : 0.34;

  // lower body
  mb.box(0, ground + bodyH / 2, 0, w, bodyH, len, color);
  // hood (front, -Z) and boot (rear, +Z) sloped shapes approximated by stepped boxes
  mb.box(0, ground + bodyH + 0.08, -len * 0.28, w * 0.94, 0.14, len * 0.32, color);
  mb.box(0, ground + bodyH + 0.08, len * 0.30, w * 0.94, 0.14, len * 0.28, color);
  // cabin
  const cabinZ = suv ? 0.18 : 0.12;
  mb.box(0, ground + bodyH + 0.36, cabinZ, w * 0.86, 0.56, len * 0.5, roofCol);
  // roof
  mb.box(0, ground + bodyH + 0.66, cabinZ, w * 0.82, 0.06, len * 0.46, roofCol);
  // windscreen + rear window (dark glass, slightly proud of the cabin)
  mb.box(0, ground + bodyH + 0.38, cabinZ - len * 0.245, w * 0.80, 0.46, 0.06, glass);
  mb.box(0, ground + bodyH + 0.38, cabinZ + len * 0.245, w * 0.80, 0.42, 0.06, glass);
  // side windows
  for (const s of [-1, 1]) {
    mb.box(s * w * 0.42, ground + bodyH + 0.40, cabinZ, 0.05, 0.38, len * 0.42, glass);
  }
  // bumpers
  mb.box(0, ground + 0.18, -len / 2 - 0.07, w * 0.96, 0.26, 0.18, trim);
  mb.box(0, ground + 0.18, len / 2 + 0.07, w * 0.96, 0.26, 0.18, trim);
  // grille
  mb.box(0, ground + bodyH * 0.72, -len / 2 - 0.02, w * 0.5, 0.18, 0.06, dark);
  // headlights / tail lights (emissive markers)
  for (const s of [-1, 1]) {
    mb.box(s * w * 0.34, ground + bodyH * 0.68, -len / 2 - 0.015, 0.42, 0.2, 0.04, lightF, 0, { mat: MAT_LIT });
    mb.box(s * w * 0.34, ground + bodyH * 0.72, len / 2 + 0.015, 0.44, 0.18, 0.04, lightR, 0, { mat: MAT_LIT });
  }
  // mirrors
  for (const s of [-1, 1]) {
    mb.box(s * (w * 0.5 + 0.1), ground + bodyH + 0.42, -len * 0.12, 0.18, 0.12, 0.1, trim);
  }
  // wheel arches (dark cutouts)
  for (const s of [-1, 1]) for (const zs of [-1, 1]) {
    mb.box(s * (w * 0.47), wheelR + 0.02, zs * len * 0.30, 0.14, wheelR * 1.6, wheelR * 2.6, dark);
  }
  // taxi sign on the roof
  if (opts.taxi) {
    mb.box(0, ground + bodyH + 0.78, cabinZ, 0.56, 0.20, 0.22, [0.95, 0.82, 0.2], 0, { mat: MAT_EMISSIVE });
  }
  // roof rack on SUVs
  if (suv) {
    for (const s of [-1, 1]) mb.box(s * w * 0.33, ground + bodyH + 0.78, cabinZ, 0.06, 0.07, len * 0.4, trim);
  }

  const vertices = mb.buildVertexArray().slice();
  // edges: indices are required for >65535 verts only; small meshes are fine.
  return {
    vertices,
    indices: null,
    wheels: [
      { x: -w * 0.5 + 0.04, y: wheelR, z: -len * 0.30, r: wheelR, side: -1 },
      { x: w * 0.5 - 0.04, y: wheelR, z: -len * 0.30, r: wheelR, side: 1 },
      { x: -w * 0.5 + 0.04, y: wheelR, z: len * 0.30, r: wheelR, side: -1 },
      { x: w * 0.5 - 0.04, y: wheelR, z: len * 0.30, r: wheelR, side: 1 },
    ],
  };
}

/** A single wheel mesh (centred at origin, axle along X). */
export function buildWheelMesh(r, width) {
  const mb = new MeshBuilder(1024);
  const tire = [0.07, 0.07, 0.08];
  const hub = [0.70, 0.70, 0.73];
  const S = 18, hw = width / 2;
  const P = (x, y, z) => [x, y, z];
  // tread
  for (let j = 0; j < S; j++) {
    const a0 = (j / S) * Math.PI * 2, a1 = ((j + 1) / S) * Math.PI * 2;
    const y0 = Math.cos(a0) * r, z0 = Math.sin(a0) * r;
    const y1 = Math.cos(a1) * r, z1 = Math.sin(a1) * r;
    const n0 = [0, Math.cos(a0), Math.sin(a0)];
    const n1 = [0, Math.cos(a1), Math.sin(a1)];
    const pA = P(-hw, y0, z0), pB = P(hw, y0, z0), pC = P(hw, y1, z1), pD = P(-hw, y1, z1);
    mb.pushVert(pA[0], pA[1], pA[2], n0[0], n0[1], n0[2], tire[0], tire[1], tire[2], 0, 0, MAT_LIT);
    mb.pushVert(pC[0], pC[1], pC[2], n1[0], n1[1], n1[2], tire[0], tire[1], tire[2], 0, 0, MAT_LIT);
    mb.pushVert(pB[0], pB[1], pB[2], n0[0], n0[1], n0[2], tire[0], tire[1], tire[2], 0, 0, MAT_LIT);
    mb.pushVert(pA[0], pA[1], pA[2], n0[0], n0[1], n0[2], tire[0], tire[1], tire[2], 0, 0, MAT_LIT);
    mb.pushVert(pD[0], pD[1], pD[2], n1[0], n1[1], n1[2], tire[0], tire[1], tire[2], 0, 0, MAT_LIT);
    mb.pushVert(pC[0], pC[1], pC[2], n1[0], n1[1], n1[2], tire[0], tire[1], tire[2], 0, 0, MAT_LIT);
  }
  // side discs: tire wall + hub + spokes
  for (const s of [-1, 1]) {
    const x = s * hw;
    const n = [s, 0, 0];
    const hubR = r * 0.60;
    for (let j = 0; j < S; j++) {
      const a0 = (j / S) * Math.PI * 2, a1 = ((j + 1) / S) * Math.PI * 2;
      const p0 = [x, Math.cos(a0) * r, Math.sin(a0) * r];
      const p1 = [x, Math.cos(a1) * r, Math.sin(a1) * r];
      if (s > 0) mb.tri([x, 0, 0], p0, p1, n, tire);
      else mb.tri([x, 0, 0], p1, p0, n, tire);
      const h0 = [x + s * 0.02, Math.cos(a0) * hubR, Math.sin(a0) * hubR];
      const h1 = [x + s * 0.02, Math.cos(a1) * hubR, Math.sin(a1) * hubR];
      if (s > 0) mb.tri([x + s * 0.02, 0, 0], h0, h1, n, hub);
      else mb.tri([x + s * 0.02, 0, 0], h1, h0, n, hub);
    }
    // 5 spokes
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const px = x + s * 0.03, cy = Math.cos(a), cz = Math.sin(a);
      const rx = -cz * 0.07, rz = cy * 0.07;
      const a1 = [px, cy * hubR * 1.02, cz * hubR * 1.02];
      const b1 = [px, cy * 0.15 + rx, cz * 0.15 + rz];
      const c1 = [px, cy * 0.15 - rx, cz * 0.15 - rz];
      if (s > 0) mb.tri(b1, c1, a1, n, tire);
      else mb.tri(c1, b1, a1, n, tire);
    }
  }
  return { vertices: mb.buildVertexArray().slice(), indices: null };
}

/** Checkpoint gate arch (two posts + beam + hanging banner), open ends along local Z. */
export function buildGateModel(halfWidth = 14, height = 7.5) {
  const mb = new MeshBuilder(1024);
  const post = [0.98, 0.98, 0.98];
  const glow = [1.0, 0.78, 0.26];
  const hw = halfWidth;
  mb.box(-hw, height / 2, 0, 1.0, height, 1.0, post);
  mb.box(hw, height / 2, 0, 1.0, height, 1.0, post);
  mb.box(0, height + 0.45, 0, hw * 2 + 1, 0.9, 1.0, post);
  mb.box(0, height + 1.05, 0, hw * 2 + 1.4, 0.25, 1.3, glow);
  // base plinths
  mb.box(-hw, 0.35, 0, 1.6, 0.7, 1.6, post);
  mb.box(hw, 0.35, 0, 1.6, 0.7, 1.6, post);
  // hanging banner in the middle (thin, high up so the car passes under)
  mb.box(0, height - 1.0, 0, 4.6, 1.5, 0.12, [0.1, 0.36, 0.38], 0, { mat: MAT_EMISSIVE });
  return { vertices: mb.buildVertexArray().slice(), indices: null };
}

/** Floating lantern collectible: octahedron-ish prism + cap + glow ring. */
export function buildLanternModel() {
  const mb = new MeshBuilder(512);
  const gold = [0.95, 0.72, 0.24];
  // body: two stacked pyramids
  mb.spire(0, 0.55, 0, 0.55, 0.75, gold, 6);
  mb.spire(0, 1.3, 0, 0.55, -0.75, gold, 6);
  // inner glow
  mb.box(0, 0.55, 0, 0.38, 0.42, 0.38, [1.0, 0.86, 0.45], 0, { mat: MAT_EMISSIVE });
  // cap + ring
  mb.cyl(0, 1.75, 0, 0.32, 0.16, 2.05, gold, 6, true);
  return { vertices: mb.buildVertexArray().slice(), indices: null };
}

/** Street lamp (pole + arm + warm head). Also used for traffic lights. */
export function buildLampModel() {
  const mb = new MeshBuilder(512);
  const metal = [0.24, 0.25, 0.27];
  mb.cyl(0, 0, 0, 0.16, 0.11, 8.0, metal, 8, false);
  mb.box(0.9, 8.0, 0, 2.0, 0.12, 0.12, metal);
  mb.box(1.7, 7.85, 0, 0.7, 0.16, 0.42, [1.0, 0.82, 0.45], 0, { mat: MAT_EMISSIVE });
  return { vertices: mb.buildVertexArray().slice(), indices: null };
}

/** Dust/smoke particle pool rendered as GL_POINTS. */
export class Particles {
  constructor(max = 600) {
    this.max = max;
    this.count = 0;
    this.pos = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.col = new Float32Array(max * 4);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.data = new Float32Array(max * 8); // pos3,size,color4
  }
  spawn(x, y, z, vx, vy, vz, life, size, color, grow = 1) {
    if (this.count >= this.max) return;
    const i = this.count++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life;
    this.size[i] = size; this.grow[i] = grow;
    this.col[i * 4] = color[0]; this.col[i * 4 + 1] = color[1]; this.col[i * 4 + 2] = color[2]; this.col[i * 4 + 3] = color[3];
  }
  step(dt) {
    for (let i = this.count - 1; i >= 0; i--) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // swap-remove
        const last = --this.count;
        if (i !== last) {
          for (let k = 0; k < 3; k++) {
            this.pos[i * 3 + k] = this.pos[last * 3 + k];
            this.vel[i * 3 + k] = this.vel[last * 3 + k];
          }
          for (let k = 0; k < 4; k++) this.col[i * 4 + k] = this.col[last * 4 + k];
          this.life[i] = this.life[last]; this.maxLife[i] = this.maxLife[last];
          this.size[i] = this.size[last]; this.grow[i] = this.grow[last];
        }
        continue;
      }
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.vel[i * 3] *= Math.max(0, 1 - 0.8 * dt);
      this.vel[i * 3 + 2] *= Math.max(0, 1 - 0.8 * dt);
      this.size[i] += this.grow[i] * dt;
      if (this.pos[i * 3 + 1] < 0.05) this.pos[i * 3 + 1] = 0.05;
    }
  }
  pack() {
    const d = this.data;
    for (let i = 0; i < this.count; i++) {
      const t = this.life[i] / this.maxLife[i];
      const o = i * 8;
      d[o] = this.pos[i * 3]; d[o + 1] = this.pos[i * 3 + 1]; d[o + 2] = this.pos[i * 3 + 2];
      d[o + 3] = this.size[i];
      d[o + 4] = this.col[i * 4]; d[o + 5] = this.col[i * 4 + 1]; d[o + 6] = this.col[i * 4 + 2];
      d[o + 7] = this.col[i * 4 + 3] * t;
    }
    return d.subarray(0, this.count * 8);
  }
}
