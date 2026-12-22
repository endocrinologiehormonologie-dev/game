'use strict';
// CPU-side mesh builder. Vertex layout (13 floats):
//   position(3) normal(3) uv(2) colour(3, sRGB) layer(1) extra(1)
// "extra" means emissive strength (>0), instance-tinted paint (-1), or for
// foliage the wind flex weight.

const STRIDE = 13;

function mat(layer, color, extra) {
  return { layer, color: color || [1, 1, 1], extra: extra || 0 };
}

class Mesh {
  constructor() { this.v = []; }
  get count() { return this.v.length / STRIDE; }

  vert(p, n, u, v, m, color, extra) {
    const c = color || m.color;
    this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], u, v, c[0], c[1], c[2], m.layer,
      extra === undefined ? m.extra : extra);
  }

  // Triangle with per-vertex normals, wound so the front face matches them.
  tri(p0, p1, p2, n0, n1, n2, t0, t1, t2, m, c0, c1, c2, x0, x1, x2) {
    const face = vcross(vsub(p1, p0), vsub(p2, p0));
    const avg = [n0[0] + n1[0] + n2[0], n0[1] + n1[1] + n2[1], n0[2] + n1[2] + n2[2]];
    if (vdot(face, avg) < 0) {
      this.vert(p0, n0, t0[0], t0[1], m, c0, x0);
      this.vert(p2, n2, t2[0], t2[1], m, c2, x2);
      this.vert(p1, n1, t1[0], t1[1], m, c1, x1);
    } else {
      this.vert(p0, n0, t0[0], t0[1], m, c0, x0);
      this.vert(p1, n1, t1[0], t1[1], m, c1, x1);
      this.vert(p2, n2, t2[0], t2[1], m, c2, x2);
    }
  }

  // Planar quad a-b-c-d (in order around the edge). uv defaults to 0..1.
  quad(a, b, c, d, n, m, uv) {
    uv = uv || [[0, 1], [1, 1], [1, 0], [0, 0]];
    n = n || vnorm(vcross(vsub(b, a), vsub(c, a)));
    this.tri(a, b, c, n, n, n, uv[0], uv[1], uv[2], m);
    this.tri(a, c, d, n, n, n, uv[0], uv[2], uv[3], m);
  }

  // Horizontal rectangle with world-space UVs (tile = metres per repeat).
  ground(x0, z0, x1, z1, y, m, tile) {
    tile = tile || 1;
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, 1, 0], m,
      [[x0 / tile, z0 / tile], [x1 / tile, z0 / tile], [x1 / tile, z1 / tile], [x0 / tile, z1 / tile]]);
  }

  // Box centred at (cx, cy, cz). opts: { yaw, tile, skip: 'bottom top ...', faces: { front: mat } }
  box(cx, cy, cz, sx, sy, sz, m, opts) {
    opts = opts || {};
    const yaw = opts.yaw || 0, s = Math.sin(yaw), c = Math.cos(yaw), tile = opts.tile || 0;
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const N = (x, y, z) => [x * c + z * s, y, -x * s + z * c];
    const skip = opts.skip || '';
    const face = (name, a, b, cc, d, n, w, h) => {
      if (skip.includes(name)) return;
      const fm = (opts.faces && opts.faces[name]) || m;
      const u = tile ? w / tile : 1, v = tile ? h / tile : 1;
      this.quad(a, b, cc, d, n, fm, [[0, v], [u, v], [u, 0], [0, 0]]);
    };
    face('front', P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), N(0, 0, 1), sx, sy);
    face('back', P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), N(0, 0, -1), sx, sy);
    face('right', P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), N(1, 0, 0), sz, sy);
    face('left', P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), N(-1, 0, 0), sz, sy);
    face('top', P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz), N(0, 1, 0), sx, sz);
    face('bottom', P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, -hy, hz), P(-hx, -hy, hz), N(0, -1, 0), sx, sz);
  }

  // Smooth surface through a list of rings (each an array of points).
  // opts: { closed, material(i, k), uv(i, k), color(i, k), extra(i, k), flip }
  loft(rings, m, opts) {
    opts = opts || {};
    const R = rings.length, K = rings[0].length, closed = opts.closed !== false;
    const nk = closed ? K : K - 1;
    const normals = rings.map(r => r.map(() => [0, 0, 0]));
    const centres = rings.map(r => vmul(r.reduce((a, p) => vadd(a, p), [0, 0, 0]), 1 / r.length));
    for (let i = 0; i < R - 1; i++) {
      for (let k = 0; k < nk; k++) {
        const k2 = (k + 1) % K;
        const a = rings[i][k], b = rings[i][k2], c = rings[i + 1][k2], d = rings[i + 1][k];
        let n = vcross(vsub(c, a), vsub(d, b));
        // Orient outwards, away from the ring centres.
        const mid = vmul(vadd(vadd(a, b), vadd(c, d)), 0.25);
        const inner = vmul(vadd(centres[i], centres[i + 1]), 0.5);
        if (vdot(n, vsub(mid, inner)) < 0) n = vmul(n, -1);
        if (opts.flip) n = vmul(n, -1);
        for (const [ri, ki] of [[i, k], [i, k2], [i + 1, k2], [i + 1, k]]) {
          normals[ri][ki] = vadd(normals[ri][ki], n);
        }
      }
    }
    for (const row of normals) for (let k = 0; k < K; k++) row[k] = vnorm(row[k]);
    const uv = opts.uv || ((i, k) => [k / nk, i / (R - 1)]);
    for (let i = 0; i < R - 1; i++) {
      for (let k = 0; k < nk; k++) {
        const k2 = (k + 1) % K;
        const mm = opts.material ? opts.material(i, k) : m;
        if (!mm) continue;
        const col = opts.color, ex = opts.extra;
        const C = (ri, ki) => (col ? col(ri, ki) : undefined);
        const X = (ri, ki) => (ex ? ex(ri, ki) : undefined);
        const a = rings[i][k], b = rings[i][k2], c = rings[i + 1][k2], d = rings[i + 1][k];
        const na = normals[i][k], nb = normals[i][k2], nc = normals[i + 1][k2], nd = normals[i + 1][k];
        const ta = uv(i, k), tb = uv(i, k + 1), tc = uv(i + 1, k + 1), td = uv(i + 1, k);
        this.tri(a, b, c, na, nb, nc, ta, tb, tc, mm, C(i, k), C(i, k2), C(i + 1, k2), X(i, k), X(i, k2), X(i + 1, k2));
        this.tri(a, c, d, na, nc, nd, ta, tc, td, mm, C(i, k), C(i + 1, k2), C(i + 1, k), X(i, k), X(i + 1, k2), X(i + 1, k));
      }
    }
  }

  // Flat fan closing a ring.
  cap(ring, n, m) {
    const c = vmul(ring.reduce((a, p) => vadd(a, p), [0, 0, 0]), 1 / ring.length);
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length];
      this.tri(c, a, b, n, n, n, [0.5, 0.5], [0.5, 0.5], [0.5, 0.5], m);
    }
  }

  // Vertical cylinder / cone frustum from y0 upward.
  cylinder(cx, y0, cz, r0, r1, h, sides, m, opts) {
    opts = opts || {};
    const ring = (r, y) => {
      const out = [];
      for (let k = 0; k < sides; k++) {
        const a = k / sides * TAU;
        out.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]);
      }
      return out;
    };
    const bottom = ring(r0, y0), top = ring(r1, y0 + h);
    const uRep = opts.uRep || 1, vRep = opts.vRep || 1;
    this.loft([bottom, top], m, { uv: (i, k) => [k / sides * uRep, (1 - i) * vRep] });
    if (opts.cap !== false) this.cap(top, [0, 1, 0], opts.capMat || m);
  }

  // Cylinder between two arbitrary points (branches, poles with bends).
  tube(a, b, r0, r1, sides, m) {
    const dir = vnorm(vsub(b, a));
    const side = vnorm(vcross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = vcross(side, dir);
    const ring = (p, r) => {
      const out = [];
      for (let k = 0; k < sides; k++) {
        const t = k / sides * TAU;
        out.push(vadd(p, vadd(vmul(side, Math.cos(t) * r), vmul(up, Math.sin(t) * r))));
      }
      return out;
    };
    this.loft([ring(a, r0), ring(b, r1)], m);
  }

  dome(cx, cy, cz, r, m, squash) {
    const rings = [];
    for (let i = 0; i <= 8; i++) {
      const a = i / 8 * Math.PI / 2 * 0.98;
      const ring = [];
      for (let k = 0; k < 20; k++) {
        const b = k / 20 * TAU;
        ring.push([cx + r * Math.cos(a) * Math.cos(b), cy + r * Math.sin(a) * (squash || 1), cz + r * Math.cos(a) * Math.sin(b)]);
      }
      rings.push(ring);
    }
    this.loft(rings, m);
    this.cap(rings[8], [0, 1, 0], m);
  }

  append(other) { for (let i = 0; i < other.v.length; i++) this.v.push(other.v[i]); }

  bounds() {
    const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    for (let i = 0; i < this.v.length; i += STRIDE) {
      for (let a = 0; a < 3; a++) {
        if (this.v[i + a] < min[a]) min[a] = this.v[i + a];
        if (this.v[i + a] > max[a]) max[a] = this.v[i + a];
      }
    }
    return { min, max };
  }
}
