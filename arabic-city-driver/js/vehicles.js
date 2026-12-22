'use strict';
// Car bodies (lofted), wheels, a city bus, pedestrians, and the AI that drives
// traffic around the grid and walks people along the pavements.

const Vehicles = (() => {
  // hull: [z, half width, shoulder height]; cabin: [z, base half, roof half, roof height]
  const SPECS = {
    sedan: {
      hull: [[-2.38, 0.74, 0.86], [-2.3, 0.87, 0.99], [-2.0, 0.93, 1.04], [-1.5, 0.95, 1.05], [-0.5, 0.955, 1.0],
        [0.5, 0.955, 0.98], [1.2, 0.945, 0.95], [1.7, 0.935, 0.89], [2.15, 0.9, 0.78], [2.34, 0.83, 0.69], [2.43, 0.64, 0.56]],
      cabin: [[-1.56, 0.85, 0.75, 1.07], [-0.95, 0.87, 0.69, 1.41], [-0.5, 0.875, 0.69, 1.47], [-0.12, 0.875, 0.69, 1.48],
        [0.02, 0.875, 0.69, 1.475], [0.46, 0.87, 0.69, 1.43], [1.24, 0.83, 0.76, 0.98]],
      bPillar: 3, wheelZ: [1.46, -1.42], wheelR: 0.36, track: 0.82, bottom: 0.3, length: 4.85,
    },
    coupe: {
      hull: [[-2.25, 0.76, 0.84], [-2.15, 0.9, 0.95], [-1.6, 0.96, 0.99], [-0.4, 0.96, 0.95], [0.8, 0.96, 0.92],
        [1.7, 0.93, 0.82], [2.15, 0.88, 0.72], [2.3, 0.66, 0.56]],
      cabin: [[-1.6, 0.82, 0.68, 1.0], [-0.7, 0.85, 0.62, 1.3], [-0.3, 0.86, 0.63, 1.34], [-0.1, 0.86, 0.63, 1.34],
        [0.02, 0.86, 0.63, 1.335], [0.35, 0.85, 0.63, 1.29], [1.15, 0.82, 0.72, 0.93]],
      bPillar: 3, wheelZ: [1.42, -1.36], wheelR: 0.36, track: 0.83, bottom: 0.27, length: 4.6,
    },
    suv: {
      hull: [[-2.34, 0.84, 1.08], [-2.25, 0.96, 1.18], [-1.2, 0.99, 1.17], [0.6, 0.99, 1.12], [1.35, 0.98, 1.1],
        [2.05, 0.95, 0.98], [2.3, 0.88, 0.86], [2.38, 0.7, 0.72]],
      cabin: [[-2.26, 0.9, 0.82, 1.3], [-2.05, 0.91, 0.78, 1.8], [-0.9, 0.92, 0.79, 1.86], [-0.3, 0.92, 0.79, 1.86],
        [-0.16, 0.92, 0.79, 1.86], [0.55, 0.91, 0.78, 1.8], [1.36, 0.88, 0.82, 1.12]],
      bPillar: 3, wheelZ: [1.45, -1.45], wheelR: 0.42, track: 0.86, bottom: 0.42, length: 4.75,
    },
    pickup: {
      hull: [[-2.6, 0.9, 0.98], [-2.55, 0.99, 1.02], [-0.5, 0.99, 1.02], [-0.4, 0.99, 1.12], [1.2, 0.99, 1.1],
        [2.1, 0.96, 1.0], [2.45, 0.9, 0.86], [2.52, 0.72, 0.72]],
      cabin: [[-0.45, 0.91, 0.82, 1.2], [-0.33, 0.91, 0.78, 1.84], [0.1, 0.92, 0.79, 1.88], [0.4, 0.92, 0.79, 1.88],
        [0.52, 0.92, 0.79, 1.87], [0.9, 0.9, 0.78, 1.8], [1.7, 0.87, 0.82, 1.07]],
      bPillar: 3, wheelZ: [1.62, -1.62], wheelR: 0.43, track: 0.88, bottom: 0.45, length: 5.15,
    },
  };

  const TRIM = mat(L.white, [0.1, 0.1, 0.11]);
  const CHROME = mat(L.chrome, [0.8, 0.81, 0.83]);
  const GLASS = mat(L.carGlass, [0.16, 0.2, 0.25]);

  function sample(table, z, col) {
    if (z <= table[0][0]) return table[0][col];
    for (let i = 1; i < table.length; i++) {
      if (z <= table[i][0]) {
        const a = table[i - 1], b = table[i], t = (z - a[0]) / (b[0] - a[0]);
        return a[col] + (b[col] - a[col]) * t;
      }
    }
    return table[table.length - 1][col];
  }

  function hullRing(spec, z) {
    const w = sample(spec.hull, z, 1), top = sample(spec.hull, z, 2);
    const end = Math.min(z - spec.hull[0][0], spec.hull[spec.hull.length - 1][0] - z);
    let bottom = spec.bottom + Math.max(0, 0.3 - end) * 0.45;
    const arch = spec.wheelR + 0.09;
    for (const wz of spec.wheelZ) {
      const d = Math.abs(z - wz);
      if (d < arch) bottom = Math.max(bottom, spec.wheelR + Math.sqrt(arch * arch - d * d) * 0.98);
    }
    bottom = Math.min(bottom, top - 0.12);
    const h = top - bottom;
    const half = [[0, bottom], [w * 0.82, bottom], [w * 0.975, bottom + 0.06], [w, bottom + h * 0.45],
      [w * 0.985, top - Math.min(0.13, h * 0.3)], [w * 0.945, top - 0.035], [w * 0.8, top], [w * 0.4, top + 0.025], [0, top + 0.03]];
    const ring = half.map(([x, y]) => [x, y, z]);
    for (let i = half.length - 2; i >= 1; i--) ring.push([-half[i][0], half[i][1], z]);
    return ring;
  }

  // Body without wheels. paint is a material (tinted or fixed colour).
  function body(spec, paint) {
    const m = new Mesh();
    const zs = new Set(spec.hull.map(h => h[0]));
    for (const wz of spec.wheelZ) {
      const a = spec.wheelR + 0.09;
      for (const f of [-1, -0.94, -0.75, -0.4, 0, 0.4, 0.75, 0.94, 1]) zs.add(+(wz + f * a).toFixed(3));
    }
    const stations = [...zs].filter(z => z >= spec.hull[0][0] && z <= spec.hull[spec.hull.length - 1][0]).sort((a, b) => a - b);
    const rings = stations.map(z => hullRing(spec, z));
    const K = rings[0].length;
    m.loft(rings, paint, { material: (i, k) => (k === 0 || k === K - 1 ? TRIM : paint) });
    m.cap(rings[0], [0, 0, -1], paint);
    m.cap(rings[rings.length - 1], [0, 0, 1], paint);

    // Greenhouse: glass with painted pillars and roof.
    const cab = spec.cabin.map(([z, base, roof, y]) => {
      const belt = sample(spec.hull, z, 2) - 0.02;
      const top = Math.max(y, belt + 0.03);
      const half = [[base, belt], [lerp(base, roof, 0.55), belt + (top - belt) * 0.56], [roof + 0.015, top - 0.085],
        [roof * 0.86, top - 0.012], [0, top + 0.015]];
      const ring = half.map(([x, yy]) => [x, yy, z]);
      for (let i = half.length - 2; i >= 0; i--) ring.push([-half[i][0], half[i][1], z]);
      return ring;
    });
    const last = cab.length - 2;
    m.loft(cab, paint, {
      closed: false,
      material: (i, k) => {
        const side = k <= 1 || k >= 6, corner = k === 2 || k === 5;
        if (side) return i === spec.bPillar ? TRIM : GLASS;
        if (corner) return paint;
        return i === 0 || i === last ? GLASS : paint;
      },
    });

    const tail = spec.hull[0][0], nose = spec.hull[spec.hull.length - 1][0];
    const tailTop = sample(spec.hull, tail + 0.1, 2), noseTop = sample(spec.hull, nose - 0.1, 2);
    const w = sample(spec.hull, 0, 1);
    const lamp = mat(L.white, [1, 0.96, 0.82], 0.55), red = mat(L.white, [0.85, 0.05, 0.03], 0.45);
    for (const x of [-1, 1]) {
      m.box(x * w * 0.6, noseTop - 0.08, nose - 0.075, 0.36, 0.11, 0.16, lamp);
      m.box(x * w * 0.66, tailTop - 0.13, tail + 0.035, 0.42, 0.14, 0.12, red);
      m.box(x * w * 0.9, tailTop - 0.13, tail + 0.14, 0.09, 0.14, 0.2, red);
      m.box(x * w * 0.86, tailTop - 0.13, tail + 0.03, 0.14, 0.03, 0.14, CHROME);
      // Mirrors, door handles, shut lines, exhausts.
      const belt = sample(spec.hull, 0.95, 2);
      m.box(x * (w + 0.1), belt + 0.09, spec.cabin[6][0] - 0.34, 0.2, 0.13, 0.2, paint);
      m.box(x * (w - 0.01), belt + 0.02, spec.cabin[6][0] - 0.32, 0.14, 0.05, 0.1, TRIM);
      for (const z of [-0.62, 0.34]) m.box(x * (w + 0.006), sample(spec.hull, z, 2) - 0.16, z, 0.025, 0.035, 0.16, CHROME);
      for (const z of [-0.86, 0.14, 1.04]) m.box(x * (w - 0.004), (spec.bottom + belt) / 2 + 0.03, z, 0.012, belt - spec.bottom - 0.2, 0.012, TRIM);
      m.tube([x * 0.52, spec.bottom + 0.05, tail + 0.22], [x * 0.52, spec.bottom + 0.05, tail - 0.04], 0.07, 0.075, 8, CHROME);
      m.box(x * 0.52, spec.bottom + 0.05, tail - 0.035, 0.08, 0.08, 0.01, TRIM);
    }
    m.box(0, tailTop - 0.1, tail - 0.005, w * 0.9, 0.04, 0.03, CHROME);
    m.box(0, spec.bottom + 0.16, tail + 0.06, w * 1.7, 0.2, 0.16, TRIM);
    m.box(0, spec.bottom + 0.13, nose - 0.08, w * 1.4, 0.18, 0.18, TRIM);
    const decal = mat(L.carDecals);
    const region = (u0, v0, u1, v1) => [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
    m.quad([-0.4, noseTop - 0.2, nose + 0.004], [0.4, noseTop - 0.2, nose + 0.004], [0.4, noseTop - 0.04, nose + 0.004],
      [-0.4, noseTop - 0.04, nose + 0.004], [0, 0, 1], decal, region(0.5, 0.375, 1, 0.625));
    const py = tailTop - 0.36;
    m.quad([0.27, py, tail - 0.012], [-0.27, py, tail - 0.012], [-0.27, py + 0.17, tail - 0.012], [0.27, py + 0.17, tail - 0.012],
      [0, 0, -1], decal, region(0, 0.375, 0.5, 0.625));
    return m;
  }

  // The player's car: yellow sedan with checker stripe and lit roof sign.
  function taxiBody() {
    const spec = SPECS.sedan;
    const m = body(spec, mat(L.carPaint, [0.95, 0.66, 0.05]));
    const decal = mat(L.carDecals);
    for (const x of [-1, 1]) {
      const xx = x * 0.962;
      const pts = [[xx, 0.74, -1.0], [xx, 0.74, 1.06], [xx, 0.86, 1.06], [xx, 0.86, -1.0]];
      const uv = [[0, 0.375], [2.4, 0.375], [2.4, 0.25], [0, 0.25]];
      m.quad(pts[0], pts[1], pts[2], pts[3], [x, 0, 0], decal, uv);
    }
    m.box(0, 1.515, -0.22, 0.56, 0.06, 0.22, TRIM);
    const shell = mat(L.white, [1, 0.86, 0.45], 0.4);
    m.box(0, 1.64, -0.22, 0.8, 0.2, 0.25, shell);
    const sign = mat(L.carDecals, [1, 1, 1], 0.85);
    for (const s of [-1, 1]) {
      const z = -0.22 + s * 0.129;
      m.quad([-0.39 * s, 1.545, z], [0.39 * s, 1.545, z], [0.39 * s, 1.735, z], [-0.39 * s, 1.735, z], [0, 0, s], sign,
        [[0, 0.25], [1, 0.25], [1, 0], [0, 0]]);
    }
    m.tube([0.3, 1.45, -0.8], [0.3, 1.72, -1.02], 0.012, 0.006, 4, TRIM);
    return m;
  }

  function wheel(radius) {
    const m = new Mesh();
    const tyre = mat(L.white, [0.085, 0.085, 0.09]);
    const sides = 20;
    const ring = (x, r) => {
      const out = [];
      for (let k = 0; k < sides; k++) {
        const a = k / sides * TAU;
        out.push([x, Math.cos(a) * r, Math.sin(a) * r]);
      }
      return out;
    };
    const rings = [ring(-0.13, radius * 0.66), ring(-0.14, radius * 0.9), ring(-0.1, radius), ring(0.1, radius),
      ring(0.14, radius * 0.9), ring(0.13, radius * 0.66)];
    m.loft(rings, tyre);
    for (const s of [-1, 1]) {
      m.cap(ring(s * 0.1, radius * 0.66), [s, 0, 0], mat(L.white, [0.16, 0.16, 0.17]));
      for (let k = 0; k < 5; k++) {
        const a = k / 5 * TAU;
        const dy = Math.cos(a), dz = Math.sin(a), px = -dz * 0.035, pz = dy * 0.035;
        const x = s * 0.122, r = radius * 0.64;
        m.quad([x, px, pz], [x, dy * r + px * 0.7, dz * r + pz * 0.7], [x, dy * r - px * 0.7, dz * r - pz * 0.7], [x, -px, -pz], [s, 0, 0], CHROME);
      }
      const rimOuter = ring(s * 0.128, radius * 0.66), rimInner = ring(s * 0.128, radius * 0.56);
      for (let k = 0; k < sides; k++) {
        const k2 = (k + 1) % sides;
        m.quad(rimInner[k], rimOuter[k], rimOuter[k2], rimInner[k2], [s, 0, 0], CHROME);
      }
      m.cap(ring(s * 0.132, radius * 0.17), [s, 0, 0], CHROME);
    }
    return m;
  }

  // Body plus four wheels, for parked cars.
  function withWheels(spec, mesh) {
    const out = new Mesh();
    out.append(mesh);
    const w = wheel(spec.wheelR);
    for (const [x, z] of wheelSpots(spec)) {
      for (let i = 0; i < w.v.length; i += STRIDE) {
        const v = w.v.slice(i, i + STRIDE);
        v[0] += x;
        v[1] += spec.wheelR;
        v[2] += z;
        for (const n of v) out.v.push(n);
      }
    }
    return out;
  }

  const wheelSpots = spec => [[spec.track, spec.wheelZ[0]], [-spec.track, spec.wheelZ[0]], [spec.track, spec.wheelZ[1]], [-spec.track, spec.wheelZ[1]]];

  function bus() {
    const m = new Mesh();
    const shell = mat(L.carPaint, [1, 1, 1], -1), dark = TRIM;
    m.box(0, 1.05, 0, 2.55, 1.1, 10.2, shell);
    m.box(0, 2.2, 0, 2.5, 1.2, 10.15, GLASS);
    for (let z = -5.02; z <= 5.02; z += 1.674) m.box(0, 2.2, z, 2.56, 1.22, 0.12, shell);
    m.box(0, 2.98, 0, 2.56, 0.4, 10.22, shell);
    m.box(0, 3.3, -1, 2.0, 0.26, 4.2, mat(L.white, [0.75, 0.76, 0.78]));
    m.box(0, 0.45, 0, 2.58, 0.18, 10.24, dark);
    m.box(0, 3.0, 5.12, 1.7, 0.26, 0.04, mat(L.white, [1, 0.6, 0.1], 0.8));
    for (const x of [-0.95, 0.95]) {
      m.box(x, 0.8, 5.12, 0.35, 0.16, 0.05, mat(L.white, [1, 0.95, 0.8], 0.5));
      m.box(x, 0.95, -5.12, 0.22, 0.3, 0.05, mat(L.white, [0.85, 0.05, 0.03], 0.45));
    }
    return m;
  }
  const BUS_SPEC = { wheelR: 0.48, track: 1.14, wheelZ: [3.4, -3.2], length: 10.3 };

  // ----------------------------------------------------------- pedestrians
  function person(skin, hair, pants) {
    const m = new Mesh();
    const part = (color, extra) => mat(L.stucco, color, extra);
    for (const [x, limb] of [[0.11, 1], [-0.11, 2]]) {
      m.cylinder(x, 0.08, 0, 0.075, 0.1, 0.86, 7, part(pants, limb), { cap: false });
      m.box(x, 0.05, 0.05, 0.14, 0.1, 0.27, part([0.16, 0.13, 0.12], limb));
    }
    m.cylinder(0, 0.88, 0, 0.19, 0.18, 0.18, 9, part(pants, 0));
    m.cylinder(0, 1.02, 0, 0.18, 0.23, 0.45, 9, part([1, 1, 1], 10), { capMat: part([1, 1, 1], 10) });
    m.dome(0, 1.46, 0, 0.23, part([1, 1, 1], 10), 0.4);
    for (const [x, limb] of [[0.29, 3], [-0.29, 4]]) {
      m.cylinder(x, 1.02, 0, 0.055, 0.07, 0.42, 6, part([1, 1, 1], 10 + limb));
      m.cylinder(x, 0.78, 0, 0.04, 0.052, 0.25, 6, part(skin, limb));
    }
    m.cylinder(0, 1.46, 0, 0.06, 0.06, 0.12, 6, part(skin, 0));
    m.cylinder(0, 1.55, 0.01, 0.09, 0.125, 0.12, 9, part(skin, 0), { cap: false });
    m.cylinder(0, 1.67, 0.01, 0.125, 0.12, 0.08, 9, part(skin, 0), { cap: false });
    m.dome(0, 1.74, -0.005, 0.135, part(hair, 0), 0.75);
    return m;
  }

  // ---------------------------------------------------------------- traffic
  // Signal phases: 20 s cycle. axis 0 = north/south, 1 = east/west.
  function signalState(i, j, axis, time) {
    const p = (time + i * 7 + j * 3 + (axis ? 10 : 0)) % 20;
    return p < 8 ? 'g' : p < 10 ? 'y' : 'r';
  }

  const PAINTS = [[0.82, 0.83, 0.85], [0.13, 0.13, 0.15], [0.6, 0.07, 0.05], [0.12, 0.25, 0.5], [0.93, 0.93, 0.9],
    [0.4, 0.42, 0.45], [0.18, 0.36, 0.28], [0.65, 0.5, 0.3], [0.95, 0.68, 0.05]];

  class Traffic {
    constructor(world, rnd) {
      this.world = world;
      this.rnd = rnd;
      this.cars = [];
    }

    segment(i, j, ni, nj) {
      const { roadsX, roadsZ } = this.world;
      const horizontal = ni !== i;
      const road = horizontal ? roadsZ[j] : roadsX[i];
      const ax = roadsX[i].c, az = roadsZ[j].c, bx = roadsX[ni].c, bz = roadsZ[nj].c;
      const len = Math.hypot(bx - ax, bz - az);
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      return {
        road, horizontal, ax, az, dx, dz, rx: -dz, rz: dx, len,
        start: horizontal ? roadsX[i].half : roadsZ[j].half,
        end: len - (horizontal ? roadsX[ni].half : roadsZ[nj].half),
      };
    }

    point(seg, s, lane) {
      const off = seg.road.lanes[lane];
      return [seg.ax + seg.dx * s + seg.rx * off, seg.az + seg.dz * s + seg.rz * off];
    }

    add(type, i, j, ni, nj, lane, t, tint, speed) {
      const car = {
        type, i, j, ni, nj, lane, v: speed === undefined ? 8 : speed, turn: null, stuck: 0, spin: 0,
        vmax: type === 'bus' ? this.rnd.range(7, 9) : this.rnd.range(9, 13.5),
        tint: [...(tint || this.rnd.pick(PAINTS)), 0], length: type === 'bus' ? BUS_SPEC.length : SPECS[type].length,
      };
      car.seg = this.segment(i, j, ni, nj);
      car.s = lerp(car.seg.start, car.seg.end, t);
      this.place(car);
      this.cars.push(car);
      return car;
    }

    place(car) {
      const [x, z] = this.point(car.seg, car.s, car.lane);
      car.x = x;
      car.z = z;
      car.h = Math.atan2(car.seg.dx, car.seg.dz);
    }

    randomSegment() {
      const { NX, NZ } = this.world, rnd = this.rnd;
      for (;;) {
        const i = rnd.int(0, NX), j = rnd.int(0, NZ);
        const [di, dj] = rnd.pick([[1, 0], [-1, 0], [0, 1], [0, -1]]);
        if (i + di < 0 || i + di > NX || j + dj < 0 || j + dj > NZ) continue;
        return [i, j, i + di, j + dj, rnd.int(0, 1)];
      }
    }

    // Move a far-away car to a spot the player is not looking at closely.
    respawn(car, px, pz, fwdX, fwdZ) {
      for (let tries = 0; tries < 40; tries++) {
        const [i, j, ni, nj, lane] = this.randomSegment();
        const seg = this.segment(i, j, ni, nj);
        const s = this.rnd.range(seg.start, seg.end - 8);
        const [x, z] = this.point(seg, s, lane);
        const d = Math.hypot(x - px, z - pz);
        const ahead = (x - px) * fwdX + (z - pz) * fwdZ;
        if (d < 60 || d > 260 || (d < 140 && ahead > 0)) continue;
        if (this.cars.some(o => o !== car && Math.hypot(o.x - x, o.z - z) < 14)) continue;
        Object.assign(car, { i, j, ni, nj, lane, seg, s, turn: null, v: 7, stuck: 0 });
        this.place(car);
        return;
      }
    }

    startTurn(car) {
      const { NX, NZ } = this.world, rnd = this.rnd, seg = car.seg;
      const options = [];
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = car.ni + di, b = car.nj + dj;
        if (a < 0 || a > NX || b < 0 || b > NZ || (a === car.i && b === car.j)) continue;
        const forward = di * seg.dx + dj * seg.dz, right = di * seg.rx + dj * seg.rz;
        const weight = forward > 0.5 ? 0.6 : right > 0.5 ? 0.22 : 0.18;
        options.push({ a, b, weight, lane: forward > 0.5 ? car.lane : right > 0.5 ? 1 : 0, straight: forward > 0.5 });
      }
      let pick = rnd() * options.reduce((s, o) => s + o.weight, 0);
      const o = options.find(x => (pick -= x.weight) <= 0) || options[0];
      const next = this.segment(car.ni, car.nj, o.a, o.b);
      const p0 = this.point(seg, seg.end, car.lane), p2 = this.point(next, next.start, o.lane);
      let p1;
      if (o.straight) p1 = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
      else {
        const d = (p2[0] - p0[0]) * seg.dx + (p2[1] - p0[1]) * seg.dz;
        p1 = [p0[0] + seg.dx * d, p0[1] + seg.dz * d];
      }
      const bez = t => [0, 1].map(k => (1 - t) * (1 - t) * p0[k] + 2 * (1 - t) * t * p1[k] + t * t * p2[k]);
      let len = 0, prev = p0;
      for (let k = 1; k <= 8; k++) {
        const p = bez(k / 8);
        len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
        prev = p;
      }
      car.turn = { t: 0, len: Math.max(len, 1), bez, next, node: [car.ni, car.nj, o.a, o.b], lane: o.lane, straight: o.straight };
    }

    update(dt, time, player) {
      const { roadsX, roadsZ } = this.world;
      const pfx = Math.sin(player.h), pfz = Math.cos(player.h);
      for (const car of this.cars) {
        if (Math.hypot(car.x - player.x, car.z - player.z) > 320) this.respawn(car, player.x, player.z, pfx, pfz);
        const fx = Math.sin(car.h), fz = Math.cos(car.h);
        let target = car.turn && !car.turn.straight ? 5.5 : car.vmax;
        let waiting = false;

        // Red and amber lights.
        if (!car.turn && (roadsX[car.ni].lights || roadsZ[car.nj].lights)) {
          const state = signalState(car.ni, car.nj, car.seg.horizontal ? 1 : 0, time);
          const dist = car.seg.end - 4.9 - car.length / 2 - car.s;
          if (state !== 'g' && dist > -0.8 && (state === 'r' || dist > 7)) {
            target = Math.min(target, Math.sqrt(Math.max(0, 2 * 4.5 * dist)));
            waiting = true;
          }
        }
        // Keep a gap to whatever is ahead, the player included.
        const check = (x, z, length, wide) => {
          const dx = x - car.x, dz = z - car.z;
          const ahead = dx * fx + dz * fz, side = Math.abs(dx * -fz + dz * fx);
          if (ahead > 0 && ahead < 20 && side < wide) {
            const gap = ahead - (car.length + length) / 2;
            target = Math.min(target, Math.max(0, (gap - 2) * 1.1));
          }
        };
        for (const o of this.cars) {
          if (o === car || Math.abs(o.x - car.x) > 22 || Math.abs(o.z - car.z) > 22) continue;
          if (Math.sin(o.h) * fx + Math.cos(o.h) * fz < -0.5) continue;
          check(o.x, o.z, o.length, 1.7);
        }
        check(player.x, player.z, 4.85, 2.1);

        const dv = clamp(target - car.v, -11 * dt, 3.5 * dt);
        car.v = Math.max(0, car.v + dv);
        car.tint[3] = dv < -2 * dt || car.v < 0.3 ? 1 : 0;
        car.stuck = car.v < 0.2 && !waiting ? car.stuck + dt : 0;
        if (car.stuck > 9) this.respawn(car, player.x, player.z, pfx, pfz);

        const step = car.v * dt;
        car.spin += step;
        if (car.turn) {
          const t = car.turn;
          t.t += step / t.len;
          if (t.t >= 1) {
            [car.i, car.j, car.ni, car.nj] = t.node;
            car.seg = t.next;
            car.lane = t.lane;
            car.s = t.next.start;
            car.turn = null;
            this.place(car);
          } else {
            const [x, z] = t.bez(t.t), [x2, z2] = t.bez(Math.min(1, t.t + 0.04));
            car.x = x;
            car.z = z;
            car.h = Math.atan2(x2 - x, z2 - z);
          }
        } else {
          car.s += step;
          if (car.s >= car.seg.end) this.startTurn(car);
          if (!car.turn) this.place(car);
        }
      }
    }
  }

  // ------------------------------------------------------------ pedestrians
  const SHIRTS = [[0.85, 0.2, 0.18], [0.16, 0.35, 0.62], [0.93, 0.92, 0.88], [0.14, 0.14, 0.16], [0.2, 0.5, 0.35],
    [0.95, 0.65, 0.15], [0.55, 0.3, 0.55], [0.55, 0.6, 0.66], [0.75, 0.62, 0.48]];

  class Crowd {
    constructor(world, rnd, count) {
      this.world = world;
      this.people = [];
      for (let n = 0; n < count; n++) {
        const bx = n % 3 === 0 ? rnd.int(0, world.NX - 1) : rnd.int(3, 4);
        const bz = n % 3 === 0 ? rnd.int(0, world.NZ - 1) : rnd.int(0, 6);
        const r = world.blockRect(bx, bz);
        const inset = 3.1 + rnd.range(-0.5, 0.6);
        this.people.push({
          rect: { x0: r.x0 + inset, x1: r.x1 - inset, z0: r.z0 + inset, z1: r.z1 - inset },
          s: rnd() * 260, dir: rnd.chance(0.5) ? 1 : -1, speed: rnd.range(1.0, 1.6), phase: rnd() * TAU,
          tint: rnd.pick(SHIRTS), variant: n % 3, ox: 0, oz: 0, panic: 0, x: 0, y: 0.15, z: 0, h: 0,
        });
      }
    }

    update(dt, player, speed) {
      for (const p of this.people) {
        const { x0, x1, z0, z1 } = p.rect, w = x1 - x0, d = z1 - z0, total = 2 * (w + d);
        const hurry = p.panic > 0 ? 3 : 1;
        p.s = (p.s + p.dir * p.speed * hurry * dt + total) % total;
        let s = p.s, x, z, h;
        if (s < w) { x = x0 + s; z = z0; h = Math.PI / 2; }
        else if ((s -= w) < d) { x = x1; z = z0 + s; h = 0; }
        else if ((s -= d) < w) { x = x1 - s; z = z1; h = -Math.PI / 2; }
        else { x = x0; z = z1 - (s - w); h = Math.PI; }
        // Jump clear of an approaching car.
        const dx = x + p.ox - player.x, dz = z + p.oz - player.z, dist = Math.hypot(dx, dz);
        if (dist < 4.2 && speed > 2.5 && dist > 0.01) {
          p.ox += dx / dist * 9 * dt;
          p.oz += dz / dist * 9 * dt;
          p.panic = 1.6;
        } else if (p.panic <= 0) {
          p.ox *= 1 - damp(0.8, dt);
          p.oz *= 1 - damp(0.8, dt);
        }
        p.panic -= dt;
        p.x = x + p.ox;
        p.z = z + p.oz;
        p.y = this.world.groundHeight(p.x, p.z);
        p.h = p.dir > 0 ? h : h + Math.PI;
        p.phase += p.speed * hurry * dt * 4.6;
      }
    }
  }

  return {
    SPECS, BUS_SPEC, body, taxiBody, wheel, withWheels, wheelSpots, bus, person, signalState, Traffic, Crowd,
  };
})();
