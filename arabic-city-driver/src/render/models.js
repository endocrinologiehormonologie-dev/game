// Sahra City Driver — dynamic / procedural models.
// Vehicles live in car_mesh.js (smooth lofted bodies); this module holds the
// gates, lanterns, lamps, particles and a compatibility shim for car models.

import { MeshBuilder, MAT_LIT, MAT_EMISSIVE, MAT_BLOB } from './mesh.js';
import { rngFor, rngRange, rngPick } from '../core/rng.js';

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

/** Soft contact-shadow blob decal (2×2 m quad with radial falloff in the shader, MAT_BLOB). */
export function buildBlobModel(rx = 1.35, rz = 2.7) {
  const mb = new MeshBuilder(16);
  // UV in 0..1 across the quad; the shader maps it to a radial gradient.
  mb.quadUV([-rx, 0, rz], [rx, 0, rz], [rx, 0, -rz], [-rx, 0, -rz], [0, 1, 0], [1, 1, 1], MAT_BLOB, [0, 0, 1, 0, 1, 1, 0, 1]);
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

/** Traffic signal head: three lenses on a bar. One mesh per lamp colour state
 *  is not needed — instead render a single housing-facing lens quad set whose
 *  vertices are tinted per state (MAT_EMISSIVE), drawn at each signal. */
export function buildSignalLenses() {
  const mb = new MeshBuilder(32);
  // front face of the housing looks toward -Z in local space; lenses stacked:
  // top = red (y +0.38), middle = amber (y 0), bottom = green (y -0.38)
  const off = 0.232;
  const cols = [[1.0, 0.12, 0.08], [1.0, 0.72, 0.10], [0.12, 0.95, 0.34]];
  for (let k = 0; k < 3; k++) {
    const y = 0.38 - k * 0.38;
    mb.box(0, y, -off, 0.20, 0.24, 0.035, cols[k], 0, { mat: MAT_EMISSIVE });
  }
  return { vertices: mb.buildVertexArray().slice(), indices: null };
}

/** Police light-bar strobes (drawn only while the siren is on): red left, blue
 *  right, using the dynamic lamp materials (14 = red strobe, 15 = blue). */
export function buildPoliceStrobeModel() {
  const mb = new MeshBuilder(64);
  const y = 1.58, z = -0.55;   // sits just above the roof light bar of the sedan/suv
  mb.box(-0.36, y, z, 0.36, 0.12, 0.22, [1.0, 0.12, 0.08], 0, { mat: 14 });
  mb.box(0.36, y, z, 0.36, 0.12, 0.22, [0.14, 0.36, 1.0], 0, { mat: 15 });
  return { vertices: mb.buildVertexArray().slice(), indices: null };
}

/** Turn-signal lamps for a car body (amber), one mesh per side.
 *  side = -1 left (−X), +1 right (+X). Drawn over a vehicle while it blinks. */
export function buildBlinkerModel(side) {
  const mb = new MeshBuilder(96);
  const amber = [1.0, 0.62, 0.08];
  const x = side * 0.80;
  for (const z of [-2.02, 2.02]) {
    mb.box(x, 0.70, z, 0.20, 0.10, 0.08, amber, 0, { mat: 13 });
    mb.box(x, 0.70, z + (z < 0 ? -0.005 : 0.005), 0.10, 0.16, 0.06, amber, 0, { mat: 13 });
  }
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


// Compatibility shim: v2.0 callers use buildCarModel(); the implementation now
// lives in car_mesh.js (smooth lofted bodies). New code should import from there.
export { buildCar as buildCarModel, buildWheel as buildWheelMesh } from './car_mesh.js';
