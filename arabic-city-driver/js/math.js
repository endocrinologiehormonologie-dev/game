'use strict';
// Small math toolkit. Vectors are [x, y, z]; 4x4 matrices are column-major.
// World convention: +y up, heading h means forward = (sin h, 0, cos h) and the
// driver's right-hand side = (-cos h, 0, sin h).

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const wrapAngle = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };

const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vmul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vnorm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Seeded PRNG (mulberry32) so the map is the same on every load.
function makeRng(seed) {
  let s = seed >>> 0;
  const r = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (a, b) => a + r() * (b - a);
  r.int = (a, b) => Math.floor(r.range(a, b + 1));
  r.pick = list => list[(r() * list.length) | 0];
  r.chance = p => r() < p;
  return r;
}

const M4 = {
  create() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
  perspective(out, fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    out.fill(0);
    out[0] = f / aspect; out[5] = f; out[10] = (far + near) * nf; out[11] = -1; out[14] = 2 * far * near * nf;
    return out;
  },
  ortho(out, l, r, b, t, n, f) {
    out.fill(0);
    out[0] = 2 / (r - l); out[5] = 2 / (t - b); out[10] = -2 / (f - n);
    out[12] = -(r + l) / (r - l); out[13] = -(t + b) / (t - b); out[14] = -(f + n) / (f - n); out[15] = 1;
    return out;
  },
  lookAt(out, eye, center, up) {
    const z = vnorm(vsub(eye, center)), x = vnorm(vcross(up, z)), y = vcross(z, x);
    out[0] = x[0]; out[1] = y[0]; out[2] = z[0]; out[3] = 0;
    out[4] = x[1]; out[5] = y[1]; out[6] = z[1]; out[7] = 0;
    out[8] = x[2]; out[9] = y[2]; out[10] = z[2]; out[11] = 0;
    out[12] = -vdot(x, eye); out[13] = -vdot(y, eye); out[14] = -vdot(z, eye); out[15] = 1;
    return out;
  },
  mul(out, a, b) {
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b0 + a[4 + r] * b1 + a[8 + r] * b2 + a[12 + r] * b3;
    }
    return out;
  },
};

// Frustum planes of a view-projection matrix (Gribb/Hartmann).
function frustumPlanes(m) {
  const planes = [];
  for (let i = 0; i < 3; i++) {
    for (const s of [1, -1]) {
      const a = m[3] + s * m[i], b = m[7] + s * m[4 + i], c = m[11] + s * m[8 + i], d = m[15] + s * m[12 + i];
      const l = Math.hypot(a, b, c);
      planes.push([a / l, b / l, c / l, d / l]);
    }
  }
  return planes;
}
function boxVisible(planes, min, max) {
  for (const p of planes) {
    if (p[0] * (p[0] > 0 ? max[0] : min[0]) + p[1] * (p[1] > 0 ? max[1] : min[1]) +
        p[2] * (p[2] > 0 ? max[2] : min[2]) + p[3] < 0) return false;
  }
  return true;
}
function sphereVisible(planes, x, y, z, r) {
  for (const p of planes) if (p[0] * x + p[1] * y + p[2] * z + p[3] < -r) return false;
  return true;
}

// Instance transforms are 3x4 affine matrices stored as three rows, followed by
// a tint vec4: 16 floats per instance, matching attributes 6..9.
function affine(out, o, x, y, z, yaw, pitch, roll, sx, sy, sz) {
  const cy = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  // R = Ry(yaw) * Rx(pitch) * Rz(roll)
  const m00 = cy * cr + syw * sp * sr, m01 = -cy * sr + syw * sp * cr, m02 = syw * cp;
  const m10 = cp * sr, m11 = cp * cr, m12 = -sp;
  const m20 = -syw * cr + cy * sp * sr, m21 = syw * sr + cy * sp * cr, m22 = cy * cp;
  out[o] = m00 * sx; out[o + 1] = m01 * sy; out[o + 2] = m02 * sz; out[o + 3] = x;
  out[o + 4] = m10 * sx; out[o + 5] = m11 * sy; out[o + 6] = m12 * sz; out[o + 7] = y;
  out[o + 8] = m20 * sx; out[o + 9] = m21 * sy; out[o + 10] = m22 * sz; out[o + 11] = z;
}
// out = parent(rows at p) * child(rows at c)
function affineMul(out, o, p, po, c, co) {
  for (let r = 0; r < 3; r++) {
    const a = p[po + r * 4], b = p[po + r * 4 + 1], d = p[po + r * 4 + 2], t = p[po + r * 4 + 3];
    for (let k = 0; k < 4; k++) {
      out[o + r * 4 + k] = a * c[co + k] + b * c[co + 4 + k] + d * c[co + 8 + k] + (k === 3 ? t : 0);
    }
  }
}
