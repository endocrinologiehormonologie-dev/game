'use strict';
// Meshes for trees (built from the frond and canopy photos) and street
// furniture. Each tree has an opaque trunk and an alpha-cut crown, with a
// cheaper far level of detail.

const Props = (() => {
  const leaf = layer => mat(layer, [1, 1, 1], 0);
  const metal = c => mat(L.chrome, c);

  // ------------------------------------------------------------------ fronds
  // A curved palm leaf: a strip along the rachis with a V-shaped cross section.
  function frond(mesh, origin, azimuth, elevation, length, width, droop, fold, layer, shade, centre, segments) {
    const fwd = [Math.sin(azimuth), 0, Math.cos(azimuth)];
    const side = [Math.cos(azimuth), 0, -Math.sin(azimuth)];
    let p = origin.slice();
    const rows = [];
    for (let k = 0; k <= segments; k++) {
      const t = k / segments;
      const el = elevation - droop * Math.pow(t, 1.35);
      const dir = [fwd[0] * Math.cos(el), Math.sin(el), fwd[2] * Math.cos(el)];
      const up = vnorm(vcross(dir, side));
      const upward = up[1] < 0 ? vmul(up, -1) : up;
      const w = width / 2;
      const left = vadd(p, vadd(vmul(side, -w), vmul(upward, fold * w * (0.4 + t * 0.6))));
      const right = vadd(p, vadd(vmul(side, w), vmul(upward, fold * w * (0.4 + t * 0.6))));
      rows.push({ pts: [left, p.slice(), right], t });
      p = vadd(p, vmul(dir, length / segments));
    }
    const normal = q => vnorm(vadd(vsub(q, centre), [0, 0.9, 0]));
    const flex = t => t * t * 0.9;
    for (let k = 0; k < segments; k++) {
      const a = rows[k], b = rows[k + 1];
      for (let s = 0; s < 2; s++) {
        const p0 = a.pts[s], p1 = a.pts[s + 1], p2 = b.pts[s + 1], p3 = b.pts[s];
        const u0 = s * 0.5, u1 = u0 + 0.5, v0 = 1 - a.t, v1 = 1 - b.t;
        const m = mat(layer);
        const c = [shade, shade, shade];
        mesh.tri(p0, p1, p2, normal(p0), normal(p1), normal(p2), [u0, v0], [u1, v0], [u1, v1], m, c, c, c, flex(a.t), flex(a.t), flex(b.t));
        mesh.tri(p0, p2, p3, normal(p0), normal(p2), normal(p3), [u0, v0], [u1, v1], [u0, v1], m, c, c, c, flex(a.t), flex(b.t), flex(b.t));
      }
    }
  }

  // ------------------------------------------------------------------- palms
  function palmTrunk(mesh, h, r, lean, bulb, sides, rings) {
    const loops = [];
    const centre = t => [lean * t * t, h * t, 0];
    for (let i = 0; i <= rings; i++) {
      const t = i / rings;
      let rr = r * (1 - 0.28 * t) * (1 + 0.45 * Math.pow(1 - t, 6));
      if (bulb && t > 0.9) rr *= 1 + (t - 0.9) * 7;
      const c = centre(t);
      const ring = [];
      for (let k = 0; k < sides; k++) {
        const a = k / sides * TAU;
        ring.push([c[0] + Math.cos(a) * rr, c[1], c[2] + Math.sin(a) * rr]);
      }
      loops.push(ring);
    }
    const tile = TAU * r / 2;
    mesh.loft(loops, mat(L.barkPalm, [1, 0.96, 0.9]), { uv: (i, k) => [k / sides * 2, -(i / rings) * h / tile] });
    return centre(1);
  }

  function palm(spec, rnd, detail) {
    const trunk = new Mesh(), crown = new Mesh();
    const { h, r, lean, len, count, dry, bulb } = spec;
    const top = palmTrunk(trunk, h, r, lean, bulb, detail ? 10 : 5, detail ? 9 : 3);
    const hub = [top[0], top[1] + (bulb ? 0.25 : 0.1), top[2]];
    if (bulb) {
      trunk.cylinder(top[0], top[1], top[2], r * 1.2, r * 0.45, 0.75, detail ? 8 : 5, mat(L.barkPalm, [0.85, 0.72, 0.5]), { uRep: 2 });
    }
    const n = detail ? count : Math.ceil(count * 0.45);
    for (let i = 0; i < n; i++) {
      // Spread elevations evenly from drooping outer leaves to upright core.
      const q = (i + 0.5) / n;
      const az = i * 2.39996 + rnd.range(-0.2, 0.2);
      const elevation = lerp(-0.3, 1.38, Math.pow(q, 0.85)) + rnd.range(-0.1, 0.1);
      const l = len * (q > 0.8 ? 0.78 : 1) * rnd.range(0.9, 1.08);
      const droop = lerp(1.25, 0.75, q) * spec.droop;
      const fold = lerp(-0.12, 0.42, q);
      const shade = lerp(0.82, 1.08, q) * rnd.range(0.95, 1.05);
      frond(crown, hub, az, elevation, l, l * spec.width * (detail ? 1 : 1.35), droop, fold, F.frond, shade,
        [hub[0], hub[1] - 0.6, hub[2]], detail ? 7 : 3);
    }
    for (let i = 0; i < (detail ? dry : Math.ceil(dry / 3)); i++) {
      const az = i * 2.1 + rnd.range(-0.3, 0.3);
      frond(crown, [hub[0], hub[1] - 0.35, hub[2]], az, rnd.range(-0.75, -0.35), len * rnd.range(0.55, 0.75),
        len * 0.3, 0.75, -0.3, F.frondDry, rnd.range(0.8, 1), [hub[0], hub[1], hub[2]], detail ? 5 : 2);
    }
    return { trunk, crown };
  }

  // -------------------------------------------------------------- broadleaf
  // A camera-independent leaf card with normals radiating from the crown.
  function card(mesh, c, right, up, w, h, layer, crownCentre, shade, flex) {
    const hx = vmul(right, w / 2), hy = vmul(up, h / 2);
    const pts = [vsub(vsub(c, hx), hy), vsub(vadd(c, hx), hy), vadd(vadd(c, hx), hy), vadd(vsub(c, hx), hy)];
    const uv = [[0, 1], [1, 1], [1, 0], [0, 0]];
    const normal = p => vnorm(vadd(vsub(p, crownCentre), [0, 0.5, 0]));
    const tone = p => {
      const s = shade * clamp(0.86 + (p[1] - crownCentre[1]) * 0.09, 0.66, 1.12);
      return [s, s, s];
    };
    const m = leaf(layer);
    mesh.tri(pts[0], pts[1], pts[2], normal(pts[0]), normal(pts[1]), normal(pts[2]), uv[0], uv[1], uv[2], m,
      tone(pts[0]), tone(pts[1]), tone(pts[2]), flex, flex, flex);
    mesh.tri(pts[0], pts[2], pts[3], normal(pts[0]), normal(pts[2]), normal(pts[3]), uv[0], uv[2], uv[3], m,
      tone(pts[0]), tone(pts[2]), tone(pts[3]), flex, flex, flex);
  }

  function crossed(mesh, c, w, h, layer, planes, shade, flex) {
    for (let i = 0; i < planes; i++) {
      const a = i / planes * Math.PI;
      card(mesh, c, [Math.cos(a), 0, Math.sin(a)], [0, 1, 0], w, h, layer, c, shade, flex);
    }
  }

  function broadleaf(spec, rnd, detail) {
    const trunk = new Mesh(), crown = new Mesh();
    const { trunkH, cy, rx, ry, layer, clusters, aspect } = spec;
    const bark = mat(L.barkTree, spec.bark);
    trunk.cylinder(0, 0, 0, 0.2, 0.13, trunkH, detail ? 9 : 5, bark, { cap: false, uRep: 1, vRep: trunkH / 1.2 });
    const centre = [0, cy, 0];
    if (detail) {
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * TAU + rnd.range(-0.4, 0.4);
        trunk.tube([0, trunkH - 0.3, 0], [Math.cos(a) * rx * 0.55, cy + rnd.range(-0.3, 0.6), Math.sin(a) * rx * 0.55], 0.1, 0.035, 5, bark);
      }
    }
    crossed(crown, centre, rx * 2, rx * 2 / aspect, layer, 3, 0.9, 0.18);
    const n = detail ? clusters : 0;
    for (let i = 0; i < n; i++) {
      // Fibonacci-sphere placement keeps the clusters evenly spread.
      const y = 1 - (i + 0.5) / n * 1.75;
      const ring = Math.sqrt(Math.max(0, 1 - y * y));
      const a = i * 2.39996;
      const k = rnd.range(0.62, 0.88);
      const p = [Math.cos(a) * ring * rx * k, cy + y * ry * k, Math.sin(a) * ring * rx * k];
      const out = vnorm([Math.cos(a) * ring, y * 0.5, Math.sin(a) * ring]);
      let right = vnorm(vcross([0, 1, 0], out));
      let up = vcross(out, right);
      const roll = rnd.range(-0.5, 0.5);
      [right, up] = [vadd(vmul(right, Math.cos(roll)), vmul(up, Math.sin(roll))), vsub(vmul(up, Math.cos(roll)), vmul(right, Math.sin(roll)))];
      const size = spec.cluster * rnd.range(0.85, 1.15);
      card(crown, p, right, up, size, size / aspect, layer, centre, rnd.range(0.92, 1.12), 0.3);
    }
    return { trunk, crown };
  }

  function bush(rnd, detail) {
    const crown = new Mesh();
    crossed(crown, [0, 0.48, 0], 1.7, 1.15, F.crown, detail ? 3 : 2, 1.22, 0.06);
    if (detail) {
      card(crown, [0, 0.72, 0], [1, 0, 0], [0, 0, -1], 1.25, 1.1, F.canopy, [0, 0.2, 0], 1.2, 0.05);
    }
    return { trunk: new Mesh(), crown };
  }

  function agave(rnd, detail) {
    const crown = new Mesh();
    const n = detail ? 16 : 8;
    for (let i = 0; i < n; i++) {
      const q = i / n;
      frond(crown, [0, 0.12, 0], i * 2.39996, lerp(0.35, 1.3, q), rnd.range(0.75, 1.1), 0.42, 0.55, 0.3,
        F.frond, rnd.range(0.78, 0.95), [0, 0, 0], detail ? 3 : 2);
    }
    return { trunk: new Mesh(), crown };
  }

  function trees() {
    const rnd = makeRng(7);
    const palms = {
      palmDate: { h: 7.2, r: 0.33, lean: 0.25, len: 3.6, width: 0.52, count: 34, dry: 6, bulb: true, droop: 1 },
      palmTall: { h: 10.6, r: 0.27, lean: 0.6, len: 3.4, width: 0.5, count: 28, dry: 5, bulb: true, droop: 1.05 },
      palmFan: { h: 13.5, r: 0.19, lean: 0.45, len: 2.4, width: 0.62, count: 26, dry: 10, bulb: false, droop: 0.9 },
    };
    const leaves = {
      leafy: { trunkH: 2.9, cy: 4.7, rx: 2.7, ry: 1.9, layer: F.canopy, clusters: 24, cluster: 2.3, aspect: window.TEXTURE_ASPECT.canopy, bark: [0.92, 0.9, 0.86] },
      round: { trunkH: 2.6, cy: 4.0, rx: 2.1, ry: 1.75, layer: F.crown, clusters: 18, cluster: 1.8, aspect: window.TEXTURE_ASPECT.crown, bark: [1.12, 1.08, 1.02] },
    };
    const out = {};
    for (const [k, s] of Object.entries(palms)) out[k] = { near: palm(s, rnd, true), far: palm(s, rnd, false), radius: s.len + 1, height: s.h };
    for (const [k, s] of Object.entries(leaves)) out[k] = { near: broadleaf(s, rnd, true), far: broadleaf(s, rnd, false), radius: s.rx + 0.8, height: s.cy };
    out.bush = { near: bush(rnd, true), far: bush(rnd, false), radius: 1.2, height: 0.5 };
    out.agave = { near: agave(rnd, true), far: agave(rnd, false), radius: 1.3, height: 0.5 };
    return out;
  }

  // ------------------------------------------------------------ furniture
  function lamp() {
    const m = new Mesh();
    const pole = metal([0.36, 0.37, 0.39]);
    m.cylinder(0, 0, 0, 0.16, 0.14, 0.7, 8, pole);
    m.cylinder(0, 0.7, 0, 0.1, 0.07, 6.6, 8, pole);
    const arc = [[0, 7.3, 0], [0, 7.75, 0.35], [0, 7.95, 0.95], [0, 7.95, 1.8]];
    for (let i = 0; i < arc.length - 1; i++) m.tube(arc[i], arc[i + 1], 0.06, 0.055, 6, pole);
    m.box(0, 7.9, 2.1, 0.34, 0.16, 0.7, pole);
    m.box(0, 7.8, 2.12, 0.24, 0.07, 0.48, mat(L.white, [1, 0.92, 0.7], 0.6));
    return m;
  }

  function signalPole() {
    const m = new Mesh();
    const pole = metal([0.3, 0.31, 0.33]);
    m.cylinder(0, 0, 0, 0.2, 0.18, 0.5, 8, pole);
    m.cylinder(0, 0.5, 0, 0.13, 0.11, 6.1, 8, pole);
    m.box(0, 2.6, -0.16, 0.34, 0.5, 0.18, mat(L.white, [0.85, 0.66, 0.1]));
    return m;
  }

  // Unit-length arm along +x; the instance stretches it to the lane.
  function signalArm() {
    const m = new Mesh();
    m.tube([0, 6.35, 0], [1.02, 6.3, 0], 0.09, 0.07, 6, metal([0.3, 0.31, 0.33]));
    return m;
  }

  function signalHead() {
    const m = new Mesh();
    const body = mat(L.white, [0.13, 0.13, 0.12]);
    m.box(0, 0, 0, 0.46, 1.52, 0.42, body);
    for (const y of [0.47, 0, -0.47]) m.box(0, y + 0.17, -0.3, 0.38, 0.05, 0.2, body);
    return m;
  }

  function lens() {
    const m = new Mesh();
    const surface = mat(L.white, [1, 1, 1], -2);
    const n = [0, 0, -1];
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * TAU, b = (k + 1) / 12 * TAU;
      m.tri([0, 0, 0], [Math.cos(a) * 0.15, Math.sin(a) * 0.15, 0], [Math.cos(b) * 0.15, Math.sin(b) * 0.15, 0], n, n, n,
        [0.5, 0.5], [1, 0.5], [0.5, 1], surface);
    }
    return m;
  }

  function bench() {
    const m = new Mesh();
    const wood = mat(L.barkTree, [1.15, 0.78, 0.5]), iron = metal([0.2, 0.2, 0.22]);
    for (let i = 0; i < 3; i++) m.box(0, 0.48, -0.18 + i * 0.18, 1.8, 0.05, 0.14, wood, { tile: 1 });
    for (let i = 0; i < 2; i++) m.box(0, 0.72 + i * 0.19, -0.3, 1.8, 0.13, 0.05, wood, { tile: 1 });
    for (const x of [-0.8, 0.8]) {
      m.box(x, 0.24, 0, 0.07, 0.48, 0.5, iron);
      m.box(x, 0.7, -0.3, 0.07, 0.5, 0.07, iron);
    }
    return m;
  }

  function trash() {
    const m = new Mesh();
    m.cylinder(0, 0, 0, 0.29, 0.33, 0.92, 12, metal([0.14, 0.2, 0.16]), { cap: false });
    m.cylinder(0, 0.92, 0, 0.37, 0.37, 0.09, 12, metal([0.1, 0.11, 0.11]));
    return m;
  }

  function hydrant() {
    const m = new Mesh();
    const red = mat(L.carPaint, [0.75, 0.13, 0.08]);
    m.cylinder(0, 0, 0, 0.17, 0.14, 0.55, 10, red);
    m.dome(0, 0.55, 0, 0.16, red, 1);
    m.box(0, 0.38, 0, 0.48, 0.12, 0.12, red);
    return m;
  }

  // Shelter running along the kerb (local x), open towards the road (+z).
  function busStop() {
    const m = new Mesh();
    const frame = metal([0.25, 0.27, 0.3]);
    for (const x of [-1.8, 1.8]) m.box(x, 1.3, -0.55, 0.1, 2.6, 0.1, frame);
    m.box(0, 2.65, 0, 4.1, 0.12, 1.6, mat(L.white, [0.16, 0.4, 0.5]));
    m.box(0, 1.45, -0.58, 3.4, 1.7, 0.05, mat(L.carGlass, [0.45, 0.6, 0.66]));
    m.box(0.4, 0.5, -0.25, 2.0, 0.08, 0.4, frame);
    m.box(-1.82, 1.3, 0.2, 0.08, 1.5, 0.7, frame);
    const ad = mat(L.billboards);
    const uv = [[0, 0.5], [0.12, 0.5], [0.12, 0.25], [0, 0.25]];
    m.quad([-1.77, 0.62, 0.53], [-1.77, 0.62, -0.13], [-1.77, 2, -0.13], [-1.77, 2, 0.53], [1, 0, 0], ad, uv);
    m.quad([-1.87, 0.62, -0.13], [-1.87, 0.62, 0.53], [-1.87, 2, 0.53], [-1.87, 2, -0.13], [-1, 0, 0], ad, uv);
    return m;
  }

  function furniture() {
    return { lamp: lamp(), signalPole: signalPole(), signalArm: signalArm(), signalHead: signalHead(), lens: lens(),
      bench: bench(), trash: trash(), hydrant: hydrant(), busStop: busStop() };
  }

  return { trees, furniture };
})();
