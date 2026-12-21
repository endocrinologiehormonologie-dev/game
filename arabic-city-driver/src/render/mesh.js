// Sahra City Driver — procedural mesh builder (pure, no GL calls).
// Interleaved vertex layout: pos(3) normal(3) color(3) uv(2) mat(1) = 12 floats.
//   mat is a material flag read by the fragment shader:
//     0 = generic lit surface (props, rubber, …)
//     1 = window glass (dark by day, warm lights at night picked by a hash)
//     2 = road asphalt (procedural grain, patches and sheen from world pos)
//     3 = unlit emissive (same as color, ignores lighting)
//     4 = car glass (glossy dark glass)
//     5 = paving (tile grid; UV.x = ambient occlusion, UV.y = tile seed)
//     6 = plaster / stone wall (weathering, streaks, dirt near the ground)
//     7 = desert sand (dunes + wind ripples)
//     8 = foliage (soft translucent leaves)
//     9 = painted metal (railings, poles, shutters)
//    10 = shopfront glass (reflective + warm interior at night)
//    11 = water (animated ripples + sky reflection)
//    12 = soft contact-shadow decal (UV in −1..1 across the quad)
// Materials 5..11 use the UV channel as (AO, seed); 0..4 ignore UV.
// Models follow the game convention: front = local -Z, right = local +X, up = +Y.

export const STRIDE = 12;
export const MAT_LIT = 0;
export const MAT_WINDOW = 1;
export const MAT_ASPHALT = 2;
export const MAT_EMISSIVE = 3;
export const MAT_CARGLASS = 4;
export const MAT_PAVING = 5;
export const MAT_STONE = 6;
export const MAT_SAND = 7;
export const MAT_LEAF = 8;
export const MAT_METAL = 9;
export const MAT_SHOPGLASS = 10;
export const MAT_WATER = 11;
export const MAT_BLOB = 12;

/** Materials whose UV channel carries (AO, seed). */
export const MAT_HAS_UV = (m) => m >= 5 && m <= 11;

export class MeshBuilder {
  constructor(capacityVerts = 1024) {
    this.data = new Float32Array(capacityVerts * STRIDE);
    this.count = 0; // vertices
  }

  reset() { this.count = 0; return this; }

  _grow(extra) {
    const need = (this.count + extra) * STRIDE;
    if (need <= this.data.length) return;
    let cap = this.data.length * 2;
    while (cap < need) cap *= 2;
    const next = new Float32Array(cap);
    next.set(this.data.subarray(0, this.count * STRIDE));
    this.data = next;
  }

  pushVert(x, y, z, nx, ny, nz, r, g, b, u, v, m) {
    this._grow(1);
    const d = this.data, o = this.count * STRIDE;
    d[o] = x; d[o + 1] = y; d[o + 2] = z;
    d[o + 3] = nx; d[o + 4] = ny; d[o + 5] = nz;
    d[o + 6] = r; d[o + 7] = g; d[o + 8] = b;
    d[o + 9] = u || 0; d[o + 10] = v || 0; d[o + 11] = m || 0;
    this.count++;
  }

  tri(a, b, c, n, col, mat, uvs) {
    const u = uvs || [0, 0, 1, 0, 1, 1];
    this.pushVert(a[0], a[1], a[2], n[0], n[1], n[2], col[0], col[1], col[2], u[0], u[1], mat || 0);
    this.pushVert(b[0], b[1], b[2], n[0], n[1], n[2], col[0], col[1], col[2], u[2], u[3], mat || 0);
    this.pushVert(c[0], c[1], c[2], n[0], n[1], n[2], col[0], col[1], col[2], u[4], u[5], mat || 0);
  }

  /** Quad a→b→c→d (counter-clockwise when viewed from the front). */
  quad(a, b, c, d, n, col, mat, uvScale) {
    const s = uvScale || 1;
    // derive uv from local extents when not given
    const w = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * s;
    const h = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) * s;
    this.pushVert(a[0], a[1], a[2], n[0], n[1], n[2], col[0], col[1], col[2], 0, 0, mat || 0);
    this.pushVert(b[0], b[1], b[2], n[0], n[1], n[2], col[0], col[1], col[2], w, 0, mat || 0);
    this.pushVert(c[0], c[1], c[2], n[0], n[1], n[2], col[0], col[1], col[2], w, h, mat || 0);
    this.pushVert(a[0], a[1], a[2], n[0], n[1], n[2], col[0], col[1], col[2], 0, 0, mat || 0);
    this.pushVert(c[0], c[1], c[2], n[0], n[1], n[2], col[0], col[1], col[2], w, h, mat || 0);
    this.pushVert(d[0], d[1], d[2], n[0], n[1], n[2], col[0], col[1], col[2], 0, h, mat || 0);
  }

  quadUV(a, b, c, d, n, col, mat, uv) {
    const u = uv || [0, 0, 1, 0, 1, 1, 0, 1];
    this.pushVert(a[0], a[1], a[2], n[0], n[1], n[2], col[0], col[1], col[2], u[0], u[1], mat || 0);
    this.pushVert(b[0], b[1], b[2], n[0], n[1], n[2], col[0], col[1], col[2], u[2], u[3], mat || 0);
    this.pushVert(c[0], c[1], c[2], n[0], n[1], n[2], col[0], col[1], col[2], u[4], u[5], mat || 0);
    this.pushVert(a[0], a[1], a[2], n[0], n[1], n[2], col[0], col[1], col[2], u[0], u[1], mat || 0);
    this.pushVert(c[0], c[1], c[2], n[0], n[1], n[2], col[0], col[1], col[2], u[4], u[5], mat || 0);
    this.pushVert(d[0], d[1], d[2], n[0], n[1], n[2], col[0], col[1], col[2], u[6], u[7], mat || 0);
  }

  /**
   * Quad a→b→c→d (counter-clockwise from the front) with a normal derived from
   * the winding and a flat-uv (AO, seed) pair on all four corners. Used by the
   * city generator for materials 5..11.
   */
  quadAO(a, b, c, d, col, mat, ao = 1, seed = 0, aoB) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const a0 = ao, a1 = ao, a2 = aoB === undefined ? ao : aoB, a3 = a2;
    this.pushVert(a[0], a[1], a[2], nx, ny, nz, col[0], col[1], col[2], a0, seed, mat);
    this.pushVert(b[0], b[1], b[2], nx, ny, nz, col[0], col[1], col[2], a1, seed, mat);
    this.pushVert(c[0], c[1], c[2], nx, ny, nz, col[0], col[1], col[2], a2, seed, mat);
    this.pushVert(a[0], a[1], a[2], nx, ny, nz, col[0], col[1], col[2], a0, seed, mat);
    this.pushVert(c[0], c[1], c[2], nx, ny, nz, col[0], col[1], col[2], a2, seed, mat);
    this.pushVert(d[0], d[1], d[2], nx, ny, nz, col[0], col[1], col[2], a3, seed, mat);
  }

  /** Oriented box centred at (cx,cy,cz), size (sx,sy,sz), rotated by yaw (rad, CCW about +Y like mat4FromYaw). */
  box(cx, cy, cz, sx, sy, sz, col, yaw, opts) {
    const o = opts || {};
    const yawR = yaw || 0;
    const s = Math.sin(yawR), c = Math.cos(yawR);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    // local → world (same convention as mat4FromYaw): x' = c*x - s*z ; z' = s*x + c*z
    const P = (lx, ly, lz) => [cx + lx * c - lz * s, cy + ly, cz + lx * s + lz * c];
    const N = (nx, ny, nz) => [nx * c - nz * s, ny, nx * s + nz * c];
    const top = o.topCol || col, side = col;
    const mat = o.mat || 0;
    this.quad(P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), N(0, 0, 1), side, mat);
    this.quad(P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), N(0, 0, -1), side, mat);
    this.quad(P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), N(1, 0, 0), side, mat);
    this.quad(P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), N(-1, 0, 0), side, mat);
    this.quad(P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz), N(0, 1, 0), top, mat);
    this.quad(P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, -hy, hz), P(-hx, -hy, hz), N(0, -1, 0), side, mat);
  }

  /** Flat quad facing +/-X or +/-Z placed slightly off a wall. */
  wallPanel(cx, cy, cz, w, h, axis, sign, col, mat, yaw) {
    const yawR = yaw || 0;
    const s = Math.sin(yawR), c = Math.cos(yawR);
    const P = (lx, ly, lz) => [cx + lx * c - lz * s, cy + ly, cz + lx * s + lz * c];
    const N = (nx, ny, nz) => [nx * c - nz * s, ny, nx * s + nz * c];
    const hw = w / 2, hh = h / 2;
    if (axis === 'z') {
      const z = sign * 0.001;
      if (sign > 0) this.quad(P(-hw, -hh, z), P(hw, -hh, z), P(hw, hh, z), P(-hw, hh, z), N(0, 0, 1), col, mat);
      else this.quad(P(hw, -hh, z), P(-hw, -hh, z), P(-hw, hh, z), P(hw, hh, z), N(0, 0, -1), col, mat);
    } else {
      const x = sign * 0.001;
      if (sign > 0) this.quad(P(x, -hh, hw), P(x, -hh, -hw), P(x, hh, -hw), P(x, hh, hw), N(1, 0, 0), col, mat);
      else this.quad(P(x, -hh, -hw), P(x, -hh, hw), P(x, hh, hw), P(x, hh, -hw), N(-1, 0, 0), col, mat);
    }
  }

  /** Dome / hemisphere with apex at (cx, cy, cz) rising along +Y. */
  dome(cx, cy, cz, r, col, segs = 20, rings = 10, yScale = 1) {
    const S = segs, R = rings;
    for (let i = 0; i < R; i++) {
      const a0 = (i / R) * Math.PI / 2, a1 = ((i + 1) / R) * Math.PI / 2;
      for (let j = 0; j < S; j++) {
        const b0 = (j / S) * Math.PI * 2, b1 = ((j + 1) / S) * Math.PI * 2;
        const pt = (a, b) => [cx + r * Math.cos(a) * Math.cos(b), cy + r * Math.sin(a) * yScale, cz + r * Math.cos(a) * Math.sin(b)];
        const nrm = (a, b) => [Math.cos(a) * Math.cos(b), Math.sin(a) / yScale, Math.cos(a) * Math.sin(b)];
        const p00 = pt(a0, b0), p01 = pt(a0, b1), p10 = pt(a1, b0), p11 = pt(a1, b1);
        const n0 = nrm(a0, (b0 + b1) / 2);
        this.tri(p00, p01, p11, n0, col);
        this.tri(p00, p11, p10, n0, col);
      }
    }
  }

  /** Vertical cylinder / truncated cone from y0 to y1, radius r0 (bottom) → r1 (top). */
  cyl(cx, y0, cz, r0, r1, y1, col, segs = 10, caps = true) {
    const S = segs;
    const slope = (r0 - r1) / Math.max(1e-4, y1 - y0);
    for (let j = 0; j < S; j++) {
      const a0 = (j / S) * Math.PI * 2, a1 = ((j + 1) / S) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const am = (a0 + a1) / 2;
      const n = [Math.cos(am), slope, Math.sin(am)];
      const nl = Math.hypot(n[0], n[1], n[2]) || 1;
      const nn = [n[0] / nl, n[1] / nl, n[2] / nl];
      const pA = [cx + r0 * c0, y0, cz + r0 * s0], pB = [cx + r0 * c1, y0, cz + r0 * s1];
      const pC = [cx + r1 * c1, y1, cz + r1 * s1], pD = [cx + r1 * c0, y1, cz + r1 * s0];
      this.quad(pA, pB, pC, pD, nn, col);
      if (caps) {
        if (r1 > 0.01) this.tri([cx, y1, cz], pD, pC, [0, 1, 0], col);
        this.tri([cx, y0, cz], pB, pA, [0, -1, 0], col);
      }
    }
  }

  /** Pyramid/spire of `sides` from radius r to a point `h` above (for minaret tops, tent roofs). */
  spire(cx, y0, cz, r, h, col, sides = 4, yaw = 0) {
    const S = sides, apex = [cx, y0 + h, cz];
    for (let j = 0; j < S; j++) {
      const a0 = yaw + (j / S) * Math.PI * 2, a1 = yaw + ((j + 1) / S) * Math.PI * 2;
      const p0 = [cx + r * Math.cos(a0), y0, cz + r * Math.sin(a0)];
      const p1 = [cx + r * Math.cos(a1), y0, cz + r * Math.sin(a1)];
      const nx = Math.cos((a0 + a1) / 2), nz = Math.sin((a0 + a1) / 2);
      const nl = Math.hypot(nx, r / h, nz) || 1;
      const n = [nx / nl, (r / h) / nl, nz / nl];
      this.tri(p0, p1, apex, n, col);
    }
  }

  /** Gable roof prism over a rectangle (centre cx,cz size w×d, base at y) with ridge along X or Z. */
  gable(cx, y, cz, w, d, h, col, alongX = true) {
    const hw = w / 2, hd = d / 2;
    if (alongX) {
      const a = [cx - hw, y, cz - hd], b = [cx + hw, y, cz - hd], c = [cx + hw, y, cz + hd], e = [cx - hw, y, cz + hd];
      const r1 = [cx - hw, y + h, cz], r2 = [cx + hw, y + h, cz];
      const n1 = [0, d / 2, -h]; let l = Math.hypot(0, n1[1], n1[2]); const nn1 = [0, n1[1] / l, n1[2] / l];
      const n2 = [0, d / 2, h]; l = Math.hypot(0, n2[1], n2[2]); const nn2 = [0, n2[1] / l, n2[2] / l];
      this.quad(a, b, r2, r1, nn1, col);
      this.quad(c, e, r1, r2, nn2, col);
      this.tri(b, c, r2, [1, 0, 0], col);
      this.tri(e, a, r1, [-1, 0, 0], col);
    } else {
      const a = [cx - hw, y, cz - hd], b = [cx + hw, y, cz - hd], c = [cx + hw, y, cz + hd], e = [cx - hw, y, cz + hd];
      const r1 = [cx, y + h, cz - hd], r2 = [cx, y + h, cz + hd];
      const n1 = [w / 2, h, 0]; let l = Math.hypot(n1[0], n1[1], n1[2]); const nn1 = [n1[0] / l, n1[1] / l, 0];
      const n2 = [-w / 2, h, 0]; l = Math.hypot(n2[0], n2[1], n2[2]); const nn2 = [n2[0] / l, n2[1] / l, 0];
      this.tri(a, b, r1, nn1, col);
      this.quad(b, c, r2, r1, nn1, col);
      this.tri(c, e, r2, nn2, col);
      this.quad(e, a, r1, r2, nn2, col);
    }
  }

  /** Palm tree. */
  palm(x, z, height, lean, rng, trunkCol = [0.46, 0.35, 0.23], leafCol = [0.26, 0.46, 0.2]) {
    const segs = 5;
    let px = x, pz = z;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs;
      const r0 = 0.34 * (1 - t0 * 0.45), r1 = 0.34 * (1 - t1 * 0.45);
      const dx = lean[0] * t0 * t0 * height, dz = lean[1] * t0 * t0 * height;
      px = x + dx; pz = z + dz;
      this.cyl(px, t0 * height, pz, r0, r1, t1 * height, [trunkCol[0] * (0.9 + 0.2 * t0), trunkCol[1] * (0.9 + 0.2 * t0), trunkCol[2]], 5, false);
    }
    const topX = x + lean[0] * height, topZ = z + lean[1] * height;
    const fronds = 7 + Math.floor(rng() * 3);
    for (let i = 0; i < fronds; i++) {
      const yaw = (i / fronds) * Math.PI * 2 + rng() * 0.5;
      const len = 2.4 + rng() * 1.4;
      const droop = 0.75 + rng() * 0.5;
      const dx = Math.cos(yaw), dz = Math.sin(yaw);
      // two-segment arched frond
      const mid = [topX + dx * len * 0.55, height + 0.25, topZ + dz * len * 0.55];
      const tip = [topX + dx * len, height - len * droop * 0.55, topZ + dz * len];
      const sx = -dz * 0.42, sz = dx * 0.42;
      const n = [0, 1, 0];
      const lc = [leafCol[0] * (0.85 + rng() * 0.3), leafCol[1] * (0.8 + rng() * 0.35), leafCol[2]];
      const base = [topX, height + 0.1, topZ];
      const mL = [mid[0] - sx, mid[1], mid[2] - sz], mR = [mid[0] + sx, mid[1], mid[2] + sz];
      this.quad(base, [base[0] - sx * 0.5, base[1], base[2] - sz * 0.5], mL, [mid[0] - sx * 0.2, mid[1], mid[2] - sz * 0.2], [n[0] - dx * 0.3, 0.85, n[2] - dz * 0.3], lc);
      this.quad([base[0] + sx * 0.5, base[1], base[2] + sz * 0.5], base, [mid[0] + sx * 0.2, mid[1], mid[2] + sz * 0.2], mR, [n[0] + dx * 0.3, 0.85, n[2] + dz * 0.3], lc);
      this.tri(mL, mid, tip, [n[0] - dx * 0.4, 0.7, n[2] - dz * 0.4], lc);
      this.tri(mid, mR, tip, [n[0] + dx * 0.4, 0.7, n[2] + dz * 0.4], lc);
    }
  }

  /** Snapshot for a sub-range of vertices (used for chunks / frustum culling). */
  mark() { return this.count; }

  buildVertexArray() {
    return this.data.subarray(0, this.count * STRIDE);
  }
}
