// Sahra City Driver — pedestrian meshes + CPU skinning (pure, no GL calls).
//
// Every pedestrian gets a low-poly humanoid built once at boot from their
// `look` (see sim/pedestrians.js). All templates have exactly PED_VERTS
// vertices laid out part-by-part in the shared 12-float vertex format
// (pos, normal, colour, uv, mat = MAT_LIT). Limb parts are rigid: each frame
// `skinPeds` poses them with forward kinematics (hip → knee → ankle,
// shoulder → elbow → wrist) from the walk-cycle phase and writes the
// world-space result into one dynamic vertex buffer, so the whole crowd is a
// single draw call (and a single sun-shadow draw call).

import { MAT_LIT, MAT_BLOB } from './mesh.js';

export const PED_VERTS = 786;   // vertices per pedestrian template (all styles; unused slots are zero-area)
export const PED_ACTIVE = 48;   // max pedestrians skinned + drawn per frame
export const PED_DRAW_RADIUS = 92;

// ---------------------------------------------------------------- 3×3 helpers
// Row-major [m00,m01,m02, m10,m11,m12, m20,m21,m22], w = M * v.
function mul3(a, b, out) {
  const a0 = a[0], a1 = a[1], a2 = a[2], a3 = a[3], a4 = a[4], a5 = a[5], a6 = a[6], a7 = a[7], a8 = a[8];
  const b0 = b[0], b1 = b[1], b2 = b[2], b3 = b[3], b4 = b[4], b5 = b[5], b6 = b[6], b7 = b[7], b8 = b[8];
  out[0] = a0 * b0 + a1 * b3 + a2 * b6; out[1] = a0 * b1 + a1 * b4 + a2 * b7; out[2] = a0 * b2 + a1 * b5 + a2 * b8;
  out[3] = a3 * b0 + a4 * b3 + a5 * b6; out[4] = a3 * b1 + a4 * b4 + a5 * b7; out[5] = a3 * b2 + a4 * b5 + a5 * b8;
  out[6] = a6 * b0 + a7 * b3 + a8 * b6; out[7] = a6 * b1 + a7 * b4 + a8 * b7; out[8] = a6 * b2 + a7 * b5 + a8 * b8;
  return out;
}
function rotEuler(rx, ry, rz, out) {
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);
  // R = Ry * Rx * Rz  (right-handed; +rx pitches a downward limb toward −Z = forward)
  out[0] = cy * cz + sy * sx * sz; out[1] = -cy * sz + sy * sx * cz; out[2] = sy * cx;
  out[3] = cx * sz;                out[4] = cx * cz;                 out[5] = -sx;
  out[6] = -sy * cz + cy * sx * sz; out[7] = sy * sz + cy * sx * cz; out[8] = cy * cx;
  return out;
}

// ---------------------------------------------------------------- template
// Body key heights (metres at scale 1, before look.height / look.build):
const HIP_Y = 0.88, KNEE_Y = 0.47, ANKLE_Y = 0.075;
const SHOULDER_Y = 1.40, ELBOW_Y = 1.10, WRIST_Y = 0.82, WAIST_Y = 0.98;
const HIP_X = 0.105, SHOULDER_X = 0.225;

class TemplateWriter {
  constructor() {
    this.verts = new Float32Array(PED_VERTS * 12);
    this.n = 0;
    this.parts = {};
  }
  begin(kind, pivot) {
    this.parts[kind] = { kind, start: this.n, end: 0, pivot: pivot.slice(0, 3) };
    return this.parts[kind];
  }
  end(kind) { this.parts[kind].end = this.n; }
  _v(x, y, z, nx, ny, nz, col, mat) {
    const o = this.n * 12, d = this.verts;
    d[o] = x; d[o + 1] = y; d[o + 2] = z;
    d[o + 3] = nx; d[o + 4] = ny; d[o + 5] = nz;
    d[o + 6] = col[0]; d[o + 7] = col[1]; d[o + 8] = col[2];
    d[o + 9] = 0; d[o + 10] = 0; d[o + 11] = mat;
    this.n++;
  }
  _quad(a, b, c, d, n, col, mat) {
    this._v(a[0], a[1], a[2], n[0], n[1], n[2], col, mat);
    this._v(b[0], b[1], b[2], n[0], n[1], n[2], col, mat);
    this._v(c[0], c[1], c[2], n[0], n[1], n[2], col, mat);
    this._v(a[0], a[1], a[2], n[0], n[1], n[2], col, mat);
    this._v(c[0], c[1], c[2], n[0], n[1], n[2], col, mat);
    this._v(d[0], d[1], d[2], n[0], n[1], n[2], col, mat);
  }
  _tri(a, b, c, n, col, mat) {
    this._v(a[0], a[1], a[2], n[0], n[1], n[2], col, mat);
    this._v(b[0], b[1], b[2], n[0], n[1], n[2], col, mat);
    this._v(c[0], c[1], c[2], n[0], n[1], n[2], col, mat);
  }
  /** Elliptical n-sided frustum from y0 (rx0,rz0) to y1 (rx1,rz1) around (cx, cz). */
  prism(cx, cz, y0, y1, rx0, rz0, rx1, rz1, col, segs, capTop, capBot) {
    for (let j = 0; j < segs; j++) {
      const a0 = (j / segs) * Math.PI * 2, a1 = ((j + 1) / segs) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const pA = [cx + rx0 * c0, y0, cz + rz0 * s0];
      const pB = [cx + rx0 * c1, y0, cz + rz0 * s1];
      const pC = [cx + rx1 * c1, y1, cz + rz1 * s1];
      const pD = [cx + rx1 * c0, y1, cz + rz1 * s0];
      const am = (a0 + a1) / 2;
      // outward normal of the tapered side wall: (cos a, (r0−r1)/h, sin a) normalised
      const yr = ((rx0 - rx1) + (rz0 - rz1)) * 0.5 / Math.max(1e-4, y1 - y0);
      const nl = Math.hypot(Math.cos(am), yr, Math.sin(am)) || 1;
      const nn = [Math.cos(am) / nl, yr / nl, Math.sin(am) / nl];
      // winding: viewed from outside, CCW → normal points outward
      this._quad(pB, pA, pD, pC, nn, col, MAT_LIT);
      if (capTop && rx1 > 0.01) this._tri([cx, y1, cz], pC, pD, [0, 1, 0], col, MAT_LIT);
      if (capBot && rx0 > 0.01) this._tri([cx, y0, cz], pA, pB, [0, -1, 0], col, MAT_LIT);
    }
  }
  /** Axis-aligned box (5 faces, skip bottom) centred at (cx, cy, cz), size sx, sy, sz. */
  box(cx, cy, cz, sx, sy, sz, col, topCol, mat) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2, y0 = cy - sy / 2, y1 = cy + sy / 2, z0 = cz - sz / 2, z1 = cz + sz / 2;
    const top = topCol || col, m = mat === undefined ? MAT_LIT : mat;
    this._quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col, m);
    this._quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], col, m);
    this._quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col, m);
    this._quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col, m);
    this._quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], top, m);
  }
}

const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

/**
 * Build the rest-pose humanoid template for one pedestrian look.
 * Local convention: front = −Z, right = +X, up = +Y, feet on y = 0.
 * Returns { verts: Float32Array(PED_VERTS*12), parts: {kind: {start,end,pivot}} }.
 */
export function buildPedTemplate(look) {
  const w = new TemplateWriter();
  const B = look.build, style = look.style, female = look.female;
  const skin = look.skin, top = look.top, bottom = look.bottom, shoe = look.shoe;
  const topDark = shade(top, 0.86);

  // ---- torso (hips → shoulders, slight taper out at the shoulders; narrower waist for female)
  w.begin('torso', [0, HIP_Y, 0]);
  w.prism(0, 0, HIP_Y - 0.02, SHOULDER_Y + 0.05,
    0.148 * B * (female ? 0.92 : 1), 0.100 * B, 0.172 * B * (female ? 0.90 : 1), 0.104 * B,
    top, 6, true, true);
  w.end('torso');

  // ---- skirt / robe lower half (tunic hem for casual + jacket, full length for thobe / abaya / dress)
  let hemY = 0.80, hemR = 0.160, hemCol = top;
  if (style === 'thobe') { hemY = 0.12; hemR = 0.200; }
  else if (style === 'abaya') { hemY = 0.06; hemR = 0.232; }
  else if (style === 'dress') { hemY = 0.38; hemR = 0.242; hemCol = bottom; }
  else if (style === 'jacket') { hemY = 0.84; hemR = 0.160; }
  const waistR = 0.152 * B;
  w.begin('skirt', [0, WAIST_Y, 0]);
  w.prism(0, 0, hemY, WAIST_Y + 0.03, hemR * B, hemR * 0.74 * B, waistR, 0.108 * B, hemCol, 8, false, true);
  w.end('skirt');

  // ---- head + neck
  w.begin('head', [0, 1.44, 0]);
  w.prism(0, 0, 1.42, 1.485, 0.048, 0.050, 0.050, 0.052, skin, 6, false, false); // neck
  w.prism(0, -0.01, 1.485, 1.70, 0.088, 0.096, 0.092, 0.100, skin, 6, false, true);
  // brow / eye line (a dark band just proud of the face) — gives the head a front
  w.box(0, 1.612, -0.096, 0.105, 0.024, 0.014, [0.10, 0.075, 0.06], null, MAT_LIT);
  w.end('head');

  // ---- headwear (always the same vertex count: crown prism + a second piece)
  const hw = look.headwear, hcol = look.head || look.hair;
  w.begin('headwear', [0, 1.58, 0]);
  if (hw === 'ghutra') {
    w.prism(0, -0.01, 1.60, 1.745, 0.118, 0.128, 0.108, 0.118, hcol, 6, true, false);
    // drape down the back and over the shoulders
    w.box(0, 1.44, 0.125, 0.26, 0.36, 0.075, hcol, null, MAT_LIT);
    w.box(0, 1.615, 0.075, 0.30, 0.05, 0.06, hcol, null, MAT_LIT); // agal cord shadow line
  } else if (hw === 'hijab') {
    w.prism(0, -0.01, 1.46, 1.745, 0.128, 0.138, 0.112, 0.122, hcol, 6, true, false);
    w.box(0, 1.36, 0.085, 0.36, 0.34, 0.13, hcol, shade(hcol, 1.04), MAT_LIT);
  } else if (hw === 'cap') {
    w.prism(0, -0.01, 1.655, 1.745, 0.103, 0.112, 0.086, 0.094, hcol, 6, true, false);
    w.box(0, 1.675, -0.155, 0.185, 0.028, 0.13, hcol, null, MAT_LIT); // brim
  } else {
    // hair: crown + back volume
    w.prism(0, -0.01, 1.60, 1.735, 0.104, 0.114, 0.090, 0.096, hcol, 6, true, false);
    w.box(0, 1.585, 0.082, 0.19, 0.20, 0.07, hcol, null, MAT_LIT);
  }
  w.end('headwear');

  // ---- legs: hip → knee → ankle → foot
  const robe = style === 'thobe' || style === 'abaya' || style === 'dress';
  const legCol = robe ? shade(bottom, 0.9) : bottom;
  const sockCol = legCol;
  for (const side of [-1, 1]) {
    const sx = side * HIP_X * B;
    const tag = side < 0 ? 'L' : 'R';
    w.begin('thigh' + tag, [sx, HIP_Y, 0]);
    w.prism(sx, 0, KNEE_Y - 0.01, HIP_Y + 0.02, 0.064 * B, 0.070 * B, 0.082 * B, 0.088 * B, legCol, 6, false, false);
    w.end('thigh' + tag);
    w.begin('shin' + tag, [sx, KNEE_Y, 0]);
    w.prism(sx, 0, ANKLE_Y, KNEE_Y + 0.01, 0.047 * B, 0.052 * B, 0.064 * B, 0.070 * B, sockCol, 6, false, false);
    w.end('shin' + tag);
    w.begin('foot' + tag, [sx, ANKLE_Y, 0]);
    w.box(sx, ANKLE_Y - 0.025, -0.055, 0.092 * B, 0.095, 0.235, shoe, shade(shoe, 1.08), MAT_LIT);
    w.end('foot' + tag);
  }

  // ---- arms: shoulder → elbow → wrist → hand
  const sleeveLong = look.sleeveLong;
  const sleeveCol = shade(top, 0.90);
  for (const side of [-1, 1]) {
    const sx = side * SHOULDER_X * B;
    const tag = side < 0 ? 'L' : 'R';
    w.begin('arm' + tag, [sx, SHOULDER_Y, 0]);
    w.prism(sx, 0, ELBOW_Y - 0.01, SHOULDER_Y + 0.02, 0.047 * B, 0.052 * B, 0.058 * B, 0.064 * B, sleeveCol, 6, false, false);
    w.end('arm' + tag);
    w.begin('forearm' + tag, [sx, ELBOW_Y, 0]);
    w.prism(sx, 0, WRIST_Y - 0.01, ELBOW_Y + 0.01, 0.036 * B, 0.040 * B, 0.047 * B, 0.052 * B,
      sleeveLong ? sleeveCol : skin, 6, false, false);
    w.end('forearm' + tag);
    w.begin('hand' + tag, [sx, WRIST_Y, 0]);
    w.box(sx, WRIST_Y - 0.045, -0.005, 0.062, 0.10, 0.075, skin, null, MAT_LIT);
    w.end('hand' + tag);
  }

  if (w.n > PED_VERTS) throw new Error('ped template over budget: ' + w.n + ' > ' + PED_VERTS);
  // pad the remaining slots with copies of vertex 0 (zero-area triangles, never rasterised)
  // so every template has the same vertex count and shares one dynamic buffer.
  const padStart = w.n;
  for (let i = w.n; i < PED_VERTS; i++) {
    const o = i * 12;
    w.verts[o] = w.verts[0]; w.verts[o + 1] = w.verts[1]; w.verts[o + 2] = w.verts[2];
    w.verts[o + 3] = 0; w.verts[o + 4] = 1; w.verts[o + 5] = 0;
    w.verts[o + 6] = w.verts[6]; w.verts[o + 7] = w.verts[7]; w.verts[o + 8] = w.verts[8];
    w.verts[o + 9] = 0; w.verts[o + 10] = 0; w.verts[o + 11] = MAT_LIT;
  }
  if (padStart < PED_VERTS) w.parts.pad = { kind: 'pad', start: padStart, end: PED_VERTS, pivot: [0, HIP_Y, 0] };
  return { verts: w.verts, parts: w.parts, used: padStart };
}

export function buildPedTemplates(list) {
  const out = new Array(list.length);
  for (let i = 0; i < list.length; i++) out[i] = buildPedTemplate(list[i].look);
  return out;
}

// ---------------------------------------------------------------- skinning
const _R = new Float32Array(9), _G = new Float32Array(9), _Torso = new Float32Array(9);
const _Yaw = new Float32Array(9);
const _w = new Float32Array(3);

/**
 * Pose one pedestrian's rigid parts into `out` at vertex offset `baseV`,
 * in world space. `hipDrop` lowers the pelvis so the planted foot stays on
 * the ground while the straight legs swing. Writes the shared 12-float layout.
 */
function posePed(out, baseV, tmpl, p, hipDrop) {
  const look = p.look;
  const B = look.build, H = look.height;
  // ---- knocked down / dead: rotate the whole body about the feet' pivot so
  // it ends up flat on the ground along its fall direction (eased by p.fall).
  const fall = p.fall || 0;
  let c = Math.cos(p.h), s = Math.sin(p.h);
  hipDrop = hipDrop || 0;
  let baseY = p.y + hipDrop * (1 - fall), baseOffZ = 0;
  if (fall > 0.001) {
    // build R = Ryaw(h) * Rx(pitch) with pitch = -fall * 1.45 rad (tips backward
    // around the feet, head ends up on the ground toward +Z of the fall dir)
    const pitch = -Math.sin(Math.min(1, fall) * Math.PI * 0.5) * Math.PI * 0.5;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    // Ryaw * Rx(column-major 3×3): row-major product
    const y0 = c, y1 = -s;            // Ryaw row 0: [c, 0, -s]
    const z0 = s, z1 = c;             // Ryaw row 2: [s, 0, c]
    // Ryaw * Rx where Rx = [[1,0,0],[0,cp,-sp],[0,sp,cp]]
    _Yaw[0] = y0;          _Yaw[1] = y1 * sp;  _Yaw[2] = y1 * cp;
    _Yaw[3] = 0;           _Yaw[4] = cp;       _Yaw[5] = -sp;
    _Yaw[6] = z0;          _Yaw[7] = z1 * sp;  _Yaw[8] = z1 * cp;
  } else {
    // Ryaw: x' = c*x - s*z ; z' = s*x + c*z (matches mat4FromYaw)
    _Yaw[0] = c; _Yaw[1] = 0; _Yaw[2] = -s;
    _Yaw[3] = 0; _Yaw[4] = 1; _Yaw[5] = 0;
    _Yaw[6] = s; _Yaw[7] = 0; _Yaw[8] = c;
  }
  const yawC = Math.cos(p.h), yawS = Math.sin(p.h);
  const tx = p.x, ty = baseY, tz = p.z;
  const parts = tmpl.parts;
  const tv = tmpl.verts;

  // Write all vertices of `kind`: local rotation R (3×3), world position of
  // its pivot (wpx, wpy, wpz) in unscaled ped-local units.
  const emit = (kind, R, wpx, wpy, wpz) => {
    const part = parts[kind];
    mul3(_Yaw, R, _G);
    const g0 = _G[0], g1 = _G[1], g2 = _G[2], g3 = _G[3], g4 = _G[4], g5 = _G[5], g6 = _G[6], g7 = _G[7], g8 = _G[8];
    // scaled normal matrix = G · diag(B, H, B)
    const m0 = g0 * B, m1 = g1 * H, m2 = g2 * B;
    const m3 = g3 * B, m4 = g4 * H, m5 = g5 * B;
    const m6 = g6 * B, m7 = g7 * H, m8 = g8 * B;
    // b = T + Ryaw * (wP − R * (Sc * restPivot))
    const pr = part.pivot;
    const rx = pr[0] * B, ry = pr[1] * H, rz = pr[2] * B;
    const dx = wpx - (R[0] * rx + R[1] * ry + R[2] * rz);
    const dy = wpy - (R[3] * rx + R[4] * ry + R[5] * rz);
    const dz = wpz - (R[6] * rx + R[7] * ry + R[8] * rz);
    const bx = tx + yawC * dx - yawS * dz;
    const by = ty + dy;
    const bz = tz + yawS * dx + yawC * dz;
    let so = part.start * 12;
    let o = (baseV + part.start) * 12;
    const oEnd = (baseV + part.end) * 12;
    for (; o < oEnd; o += 12, so += 12) {
      const x = tv[so], y = tv[so + 1], z = tv[so + 2];
      out[o] = m0 * x + m1 * y + m2 * z + bx;
      out[o + 1] = m3 * x + m4 * y + m5 * z + by;
      out[o + 2] = m6 * x + m7 * y + m8 * z + bz;
      const nx = tv[so + 3], ny = tv[so + 4], nz = tv[so + 5];
      out[o + 3] = g0 * nx + g1 * ny + g2 * nz;
      out[o + 4] = g3 * nx + g4 * ny + g5 * nz;
      out[o + 5] = g6 * nx + g7 * ny + g8 * nz;
      out[o + 6] = tv[so + 6]; out[o + 7] = tv[so + 7]; out[o + 8] = tv[so + 8];
      out[o + 9] = tv[so + 9]; out[o + 10] = tv[so + 10]; out[o + 11] = tv[so + 11];
    }
  };
  // world position of a child part's pivot: parentW + Rparent * (Sc*childRest − Sc*parentRest)
  const childW = (R, parentW, parentRest, childRest) => {
    const dx = (childRest[0] - parentRest[0]) * B;
    const dy = (childRest[1] - parentRest[1]) * H;
    const dz = (childRest[2] - parentRest[2]) * B;
    _w[0] = parentW[0] + R[0] * dx + R[1] * dy + R[2] * dz;
    _w[1] = parentW[1] + R[3] * dx + R[4] * dy + R[5] * dz;
    _w[2] = parentW[2] + R[6] * dx + R[7] * dy + R[8] * dz;
    return _w;
  };

  // ---- walk-cycle pose parameters
  const ph = p.phase, amp = p.amp;
  const sp = Math.sin(ph), cp = Math.cos(ph);
  const fem = look.female ? 0.72 : 1;
  const hur = p.hurry > 0 ? 1.2 : 1;
  // long robes hide most of the leg swing; keep just a hint of stride + shoes
  const robeK = look.style === 'abaya' ? 0.42 : look.style === 'thobe' ? 0.68 : look.style === 'dress' ? 0.80 : 1;
  const legA = 0.52 * amp * hur * robeK;
  const thighL = legA * sp, thighR = -legA * sp;
  const swingR = Math.max(0, cp), swingL = Math.max(0, -cp);
  const kneeL = -(0.08 + 0.86 * swingL * Math.sqrt(swingL)) * amp;
  const kneeR = -(0.08 + 0.86 * swingR * Math.sqrt(swingR)) * amp;
  const footL = -(thighL + kneeL) * 0.62;
  const footR = -(thighR + kneeR) * 0.62;
  const armA = 0.40 * amp * fem * hur;
  const armL = -armA * sp, armR = armA * sp;
  const elbL = (0.16 + 0.34 * Math.max(0, -sp)) * amp + 0.08;
  const elbR = (0.16 + 0.34 * Math.max(0, sp)) * amp + 0.08;
  const twist = 0.11 * sp * amp;
  const roll = 0.02 * sp * amp;
  const lean = -(0.035 + (p.speed || 0) * 0.03 * (p.hurry > 0 ? 1.4 : 1)); // negative rx = lean forward
  const skirtSway = (look.style === 'abaya' ? 0.55 : 1) * 0.075 * sp * amp;

  // ---- torso: root at the hip centre on the ped axis
  const torsoRest = parts.torso.pivot;
  const hipW = [0, torsoRest[1] * H, 0];
  rotEuler(lean, twist, roll, _Torso);
  emit('torso', _Torso, hipW[0], hipW[1], hipW[2]);
  if (parts.pad) emit('pad', _Torso, hipW[0], hipW[1], hipW[2]);

  // ---- head + headwear ride the torso, counter-twisted slightly
  rotEuler(lean * 0.55, twist * 0.45, 0, _R);
  for (const kind of ['head', 'headwear']) {
    const cw = childW(_Torso, hipW, torsoRest, parts[kind].pivot);
    emit(kind, _R, cw[0], cw[1], cw[2]);
  }

  // ---- skirt / robe hem: hangs from the waist, sways opposite to the lean
  {
    const cw = childW(_Torso, hipW, torsoRest, parts.skirt.pivot);
    rotEuler(-lean * 0.85 + skirtSway, twist * 0.35, 0.025 * sp * amp, _R);
    emit('skirt', _R, cw[0], cw[1], cw[2]);
  }

  // ---- legs: FK hip → knee → ankle (hip joints follow the pelvis)
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    const th = side < 0 ? thighL : thighR;
    const kn = side < 0 ? kneeL : kneeR;
    const ft = side < 0 ? footL : footR;
    rotEuler(th, 0, 0, _R);
    const hw = childW(_Torso, hipW, torsoRest, parts['thigh' + tag].pivot);
    const hx = hw[0], hy = hw[1], hz = hw[2];
    emit('thigh' + tag, _R, hx, hy, hz);
    const kw = childW(_R, [hx, hy, hz], parts['thigh' + tag].pivot, parts['shin' + tag].pivot);
    const kx = kw[0], ky = kw[1], kz = kw[2];
    rotEuler(th + kn, 0, 0, _R);
    emit('shin' + tag, _R, kx, ky, kz);
    const aw = childW(_R, [kx, ky, kz], parts['shin' + tag].pivot, parts['foot' + tag].pivot);
    const ax = aw[0], ay = aw[1], az = aw[2];
    rotEuler(th + kn + ft, 0, 0, _R);
    emit('foot' + tag, _R, ax, ay, az);
  }

  // ---- arms: FK shoulder → elbow → wrist (shoulders ride the torso)
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    const aa = side < 0 ? armL : armR;
    const el = side < 0 ? elbL : elbR;
    const abd = side * -0.10;              // arms sit slightly away from the body
    const sw = childW(_Torso, hipW, torsoRest, parts['arm' + tag].pivot);
    const sx = sw[0], sy = sw[1], sz = sw[2];
    rotEuler(aa, 0, abd, _R);
    emit('arm' + tag, _R, sx, sy, sz);
    const ew = childW(_R, [sx, sy, sz], parts['arm' + tag].pivot, parts['forearm' + tag].pivot);
    const ex = ew[0], ey = ew[1], ez = ew[2];
    rotEuler(aa + el, 0, abd, _R);
    emit('forearm' + tag, _R, ex, ey, ez);
    const ww = childW(_R, [ex, ey, ez], parts['forearm' + tag].pivot, parts['hand' + tag].pivot);
    emit('hand' + tag, _R, ww[0], ww[1], ww[2]);
  }
}

/**
 * Choose the pedestrians to draw, skin them into `batch.data` (contiguous
 * slots of PED_VERTS vertices, world space) and return how many were written.
 * `cam` is { eye:[x,y,z], fwd:{x,z} } or null (then only distance is used).
 */
export function skinPeds(batch, templates, list, cam, activeIdx) {
  const eye = cam && cam.eye ? cam.eye : [0, 10, 0];
  const fx = cam && cam.fwd ? cam.fwd.x : 0, fz = cam && cam.fwd ? cam.fwd.z : 0;
  const hasFwd = !!(cam && cam.fwd);
  const R2 = PED_DRAW_RADIUS * PED_DRAW_RADIUS;
  const cand = [];
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const dx = p.x - eye[0], dy = p.y - eye[1], dz = p.z - eye[2];
    const d2 = dx * dx + dz * dz + dy * dy * 0.5;
    if (d2 > R2) continue;
    let score = d2;
    if (hasFwd && d2 > 1) {
      const inv = 1 / Math.sqrt(d2);
      const front = (dx * fx + dz * fz) * inv;
      if (front < -0.15) score *= 2.5 - front * 3.0;   // behind the camera: lower priority
    }
    cand.push({ i, score });
  }
  cand.sort((a, b) => a.score - b.score);
  const n = Math.min(cand.length, PED_ACTIVE);
  const out = batch.data;
  for (let k = 0; k < n; k++) {
    const idx = cand[k].i;
    const p = list[idx];
    if (activeIdx) activeIdx[k] = idx;
    // hip drop keeps the planted foot on the ground while the straight legs swing
    const st = p.look.style;
    const robeK = st === 'abaya' ? 0.42 : st === 'thobe' ? 0.68 : st === 'dress' ? 0.80 : 1;
    const legA = 0.52 * p.amp * (p.hurry > 0 ? 1.2 : 1) * robeK;
    const drop = -HIP_Y * p.look.height * robeK * (1 - Math.cos(legA * Math.abs(Math.sin(p.phase))));
    posePed(out, k * PED_VERTS, templates[idx], p, drop);
  }
  batch.buffer.count = n * PED_VERTS;
  return n;
}

// ---------------------------------------------------------------- contact blobs
export const PED_BLOB_VERTS = 6;

/** Write one soft contact-shadow quad per drawn pedestrian into `batch.data`. */
export function buildPedBlobs(batch, list, activeIdx, n) {
  const d = batch.data;
  let o = 0;
  for (let k = 0; k < n; k++) {
    const p = list[activeIdx[k]];
    const r = 0.34 * p.look.build + 0.06;
    const y = p.y + 0.006;
    const x0 = p.x - r, x1 = p.x + r, z0 = p.z - r, z1 = p.z + r;
    // same winding + UV layout as buildBlobModel (MAT_BLOB radial falloff)
    const quad = [
      [x0, y, z1, 0, 0], [x1, y, z1, 1, 0], [x1, y, z0, 1, 1],
      [x0, y, z1, 0, 0], [x1, y, z0, 1, 1], [x0, y, z0, 0, 1],
    ];
    for (const q of quad) {
      d[o] = q[0]; d[o + 1] = q[1]; d[o + 2] = q[2];
      d[o + 3] = 0; d[o + 4] = 1; d[o + 5] = 0;
      d[o + 6] = 1; d[o + 7] = 1; d[o + 8] = 1;
      d[o + 9] = q[3]; d[o + 10] = q[4]; d[o + 11] = MAT_BLOB;
      o += 12;
    }
  }
  batch.buffer.count = n * PED_BLOB_VERTS;
  return n * PED_BLOB_VERTS;
}
