'use strict';
// Builds the city: a GTA-style grid with a palm-lined boulevard, a downtown
// skyline, shop streets, houses, parks, a beach and hills. Produces static
// geometry per chunk, instance placements, colliders and map shapes.

const World = (() => {
  const BLOCK = 72, WALK = 5, NX = 9, NZ = 10, BOULEVARD = 4;

  const widthsX = [16, 16, 16, 16, 26, 16, 16, 16, 16, 16];
  const widthsZ = [16, 16, 16, 22, 16, 16, 16, 16, 16, 16, 16];
  const centres = widths => {
    let pos = 0;
    return widths.map(w => {
      const c = pos + w / 2;
      pos += w + BLOCK;
      return c;
    });
  };
  const xs = centres(widthsX), zs = centres(widthsZ);
  const offX = xs[BOULEVARD], offZ = (zs[0] + zs[NZ]) / 2;
  const NAMES_X = ['Kasbah Road', 'Cedar Avenue', 'Olive Street', 'Jasmine Avenue', 'Sahra Boulevard',
    'Medina Street', 'Atlas Avenue', 'Oasis Street', 'Dune Avenue', 'Corniche Drive'];
  const NAMES_Z = ['Harbour Road', 'Saffron Street', 'Cypress Street', 'Grand Avenue', 'Amber Street',
    'Marina Way', 'Sunset Avenue', 'Palm Court', 'Emerald Street', 'Falcon Street', 'Hills Road'];

  // Right-hand traffic. `lanes` are lane centres measured from the road axis.
  const roadsX = xs.map((c, i) => ({
    c: c - offX, half: widthsX[i] / 2, median: i === BOULEVARD ? 2.5 : 0,
    lanes: i === BOULEVARD ? [4.4, 8.0] : [1.9, 5.3], lights: i === BOULEVARD, name: NAMES_X[i],
  }));
  const roadsZ = zs.map((c, j) => ({
    c: c - offZ, half: widthsZ[j] / 2, median: j === 3 ? 1.3 : 0,
    lanes: j === 3 ? [3.2, 7.6] : [1.9, 5.3], lights: j === 3 || j === 6, name: NAMES_Z[j],
  }));
  const X0 = roadsX[0].c - roadsX[0].half, X1 = roadsX[NX].c + roadsX[NX].half;
  const Z0 = roadsZ[0].c - roadsZ[0].half, Z1 = roadsZ[NZ].c + roadsZ[NZ].half;

  const blockRect = (bx, bz) => ({
    x0: roadsX[bx].c + roadsX[bx].half, x1: roadsX[bx + 1].c - roadsX[bx + 1].half,
    z0: roadsZ[bz].c + roadsZ[bz].half, z1: roadsZ[bz + 1].c - roadsZ[bz + 1].half,
  });

  const SPECIAL = { '2,4': 'mosque', '6,3': 'park', '1,6': 'park', '5,2': 'parking', '5,1': 'gas', '2,7': 'parking' };
  function district(bx, bz) {
    const s = SPECIAL[`${bx},${bz}`];
    if (s) return s;
    if (bz >= 6 && bx >= 2 && bx <= 6) return 'downtown';
    if (bx === 3 || bx === 4) return 'commercial';
    if (bx <= 1 || bx >= 7) return bz >= 6 ? 'midrise' : 'residential';
    return 'midrise';
  }

  const FACADE = {
    spanish: { layer: L.facadeSpanish, bayW: 3.5, bays: 2, tileH: 6.8, floorH: 3.4 },
    deco: { layer: L.facadeDeco, bayW: 3.0, bays: 3, tileH: 10.8, floorH: 3.6 },
    glass: { layer: L.facadeGlass, bayW: 2.7, bays: 6, tileH: 24, floorH: 3.43 },
    stucco: { layer: L.facadeStucco, bayW: 3.6, bays: 3, tileH: 6.4, floorH: 3.2 },
    modern: { layer: L.facadeModern, bayW: 2.0, bays: 4, tileH: 7.2, floorH: 3.6 },
  };
  const TINTS = {
    spanish: [[1, 1, 1], [1.05, 0.98, 0.9], [0.98, 0.92, 0.86], [1.08, 1.04, 0.98], [0.93, 0.86, 0.8]],
    stucco: [[1, 1, 1], [0.92, 0.98, 1.05], [1.02, 1.0, 0.86], [0.88, 0.96, 0.9], [1.05, 1.04, 1.02]],
    deco: [[1, 1, 1], [0.93, 0.9, 0.88], [1.06, 1.02, 0.96]],
    glass: [[1, 1, 1], [0.82, 0.95, 0.95], [1.05, 0.92, 0.78], [0.78, 0.86, 1.05], [1.1, 1.1, 1.1]],
    modern: [[1, 1, 1], [0.97, 0.94, 0.9]],
  };
  const TRIM = [[0.92, 0.86, 0.74], [0.86, 0.8, 0.7], [0.95, 0.93, 0.88], [0.72, 0.6, 0.48]];

  // ------------------------------------------------------------- build state
  let rnd, chunks, colliders, trees, props, parked, shapes, signalHeads;

  function chunk(i, j) {
    const key = i * 100 + j;
    let c = chunks.get(key);
    if (!c) chunks.set(key, c = { opaque: new Mesh(), decals: new Mesh() });
    return c;
  }
  const solid = (x0, z0, x1, z1) => colliders.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 });
  const post = (x, z, r) => colliders.push({ x, z, r });
  const tree = (type, x, y, z, s, tint) => {
    trees[type].push({ x, y, z, yaw: rnd() * TAU, s: s || 1, tint: tint || [1, 1, 1, 0] });
    if (type !== 'bush' && type !== 'agave') post(x, z, type.startsWith('palm') ? 0.38 : 0.3);
  };
  const prop = (type, x, y, z, yaw, tint, s) => {
    const p = { x, y, z, yaw: yaw || 0, s: s || 1, tint: tint || [1, 1, 1, 0] };
    props[type].push(p);
    return p;
  };
  const park = (x, z, yaw, type, y) => {
    const colours = [[0.82, 0.83, 0.85], [0.12, 0.12, 0.14], [0.55, 0.06, 0.05], [0.1, 0.22, 0.45], [0.92, 0.92, 0.9],
      [0.35, 0.37, 0.4], [0.16, 0.32, 0.24], [0.6, 0.45, 0.28]];
    type = type || rnd.pick(['sedan', 'sedan', 'suv', 'suv', 'pickup', 'coupe']);
    parked[type].push({ x, y: y || 0, z, yaw, s: 1, tint: [...rnd.pick(colours), 0] });
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    const hw = c * 0.98 + s * 2.35, hd = s * 0.98 + c * 2.35;
    colliders.push({ x, z, hw, hd });
  };

  // ------------------------------------------------------------------ roads
  const YELLOW = mat(L.white, [0.93, 0.7, 0.14]);
  const PAINT = mat(L.white, [0.78, 0.77, 0.73]);

  function roadStrip(vertical, road, a0, a1, c0, c1, y, mesh, m, tile) {
    if (vertical) mesh.ground(road.c + c0, a0, road.c + c1, a1, y, m, tile);
    else mesh.ground(a0, road.c + c0, a1, road.c + c1, y, m, tile);
  }

  // One road between two intersections, with markings, median and crossings.
  function roadSegment(ch, vertical, road, a0, a1) {
    const { opaque, decals } = ch;
    const h = road.half;
    roadStrip(vertical, road, a0, a1, -h, h, 0, opaque, mat(L.asphalt, [1.04, 1.0, 0.97]), 7);
    const line = (c, width, from, to, m) => roadStrip(vertical, road, from, to, c - width / 2, c + width / 2, 0.004, decals, m);
    const inner0 = a0 + 5.6, inner1 = a1 - 5.6;

    if (road.median) {
      const m = road.median, mc = (a0 + a1) / 2;
      roadStrip(vertical, road, a0 + 4.4, a1 - 4.4, -m + 0.25, m - 0.25, 0.2, opaque, mat(L.grass, [0.76, 0.8, 0.7]), 5);
      for (const side of [-1, 1]) {
        const c = side * (m - 0.13);
        const len = a1 - a0 - 8.8;
        const stone = mat(L.sidewalk, [0.95, 0.93, 0.9]);
        if (vertical) opaque.box(road.c + c, 0.11, mc, 0.26, 0.22, len, stone, { tile: 6 });
        else opaque.box(mc, 0.11, road.c + c, len, 0.22, 0.26, stone, { tile: 6 });
        line(side * (m + 0.3), 0.16, a0 + 4.4, a1 - 4.4, YELLOW);
      }
      for (const end of [a0 + 4.4, a1 - 4.4]) {
        const stone = mat(L.sidewalk, [0.95, 0.93, 0.9]);
        if (vertical) opaque.box(road.c, 0.11, end, m * 2, 0.22, 0.26, stone, { tile: 6 });
        else opaque.box(end, 0.11, road.c, 0.26, 0.22, m * 2, stone, { tile: 6 });
      }
      for (const side of [-1, 1]) line(side * (road.lanes[1] + 1.9), 0.13, inner0, inner1, PAINT);
    } else {
      line(-0.17, 0.12, inner0, inner1, YELLOW);
      line(0.17, 0.12, inner0, inner1, YELLOW);
    }
    const divider = (road.lanes[0] + road.lanes[1]) / 2;
    for (let t = inner0 + 1; t < inner1 - 3; t += 8) {
      line(-divider, 0.14, t, t + 3, PAINT);
      line(divider, 0.14, t, t + 3, PAINT);
    }
    // Zebra crossings at both ends.
    for (const [s0, s1] of [[a0 + 0.7, a0 + 3.7], [a1 - 3.7, a1 - 0.7]]) {
      for (let c = -h + 0.9; c < h - 0.8; c += 1.15) line(c, 0.55, s0, s1, PAINT);
    }
    // Stop lines on the approaching side (right-hand traffic).
    const sign = vertical ? -1 : 1;
    const from = road.median ? road.median + 0.5 : 0.35;
    roadStrip(vertical, road, a1 - 4.8, a1 - 4.35, Math.min(sign * from, sign * (h - 0.5)), Math.max(sign * from, sign * (h - 0.5)), 0.004, decals, PAINT);
    roadStrip(vertical, road, a0 + 4.35, a0 + 4.8, Math.min(-sign * from, -sign * (h - 0.5)), Math.max(-sign * from, -sign * (h - 0.5)), 0.004, decals, PAINT);
    // Manhole covers.
    for (let n = 0; n < 2; n++) {
      if (!rnd.chance(0.7)) continue;
      const along = rnd.range(inner0, inner1), across = rnd.pick([-1, 1]) * rnd.range(road.median + 1.2, h - 1.5);
      const x = vertical ? road.c + across : along, z = vertical ? along : road.c + across;
      disc(decals, x, 0.006, z, 0.55, mat(L.white, [0.34, 0.33, 0.31]));
      disc(decals, x, 0.008, z, 0.42, mat(L.roofGravel, [0.62, 0.59, 0.55]));
    }
  }

  function disc(mesh, x, y, z, r, m) {
    for (let k = 0; k < 16; k++) {
      const a = k / 16 * TAU, b = (k + 1) / 16 * TAU;
      const up = [0, 1, 0];
      mesh.tri([x, y, z], [x + Math.cos(a) * r, y, z + Math.sin(a) * r], [x + Math.cos(b) * r, y, z + Math.sin(b) * r],
        up, up, up, [0.5, 0.5], [1, 0.5], [0.5, 1], m);
    }
  }

  function buildRoads() {
    for (let i = 0; i <= NX; i++) {
      for (let j = 0; j <= NZ; j++) {
        const rx = roadsX[i], rz = roadsZ[j], ch = chunk(i, j);
        ch.opaque.ground(rx.c - rx.half, rz.c - rz.half, rx.c + rx.half, rz.c + rz.half, 0, mat(L.asphalt, [0.86, 0.84, 0.83]), 7);
        if (j < NZ) roadSegment(ch, true, rx, rz.c + rz.half, roadsZ[j + 1].c - roadsZ[j + 1].half);
        if (i < NX) roadSegment(ch, false, rz, rx.c + rx.half, roadsX[i + 1].c - roadsX[i + 1].half);
      }
    }
  }

  // ----------------------------------------------------------------- blocks
  function sidewalks(ch, r, kind) {
    const { x0, x1, z0, z1 } = r, m = mat(L.sidewalk, [0.84, 0.81, 0.77]);
    ch.opaque.ground(x0, z0, x1, z0 + WALK, 0.15, m, 6);
    ch.opaque.ground(x0, z1 - WALK, x1, z1, 0.15, m, 6);
    ch.opaque.ground(x0, z0 + WALK, x0 + WALK, z1 - WALK, 0.15, m, 6);
    ch.opaque.ground(x1 - WALK, z0 + WALK, x1, z1 - WALK, 0.15, m, 6);
    const surfaces = {
      residential: mat(L.grass, [0.76, 0.8, 0.7]), park: mat(L.grass, [0.78, 0.84, 0.72]),
      parking: mat(L.asphalt, [1, 0.97, 0.94]), gas: mat(L.sidewalk, [0.76, 0.74, 0.72]),
      mosque: mat(L.sidewalk, [0.9, 0.85, 0.77]), downtown: mat(L.sidewalk, [0.74, 0.72, 0.7]),
    };
    ch.opaque.ground(x0 + WALK, z0 + WALK, x1 - WALK, z1 - WALK, 0.15, surfaces[kind] || mat(L.sidewalk, [0.76, 0.73, 0.69]), 6);
    // Curbs, with red-painted stretches like a real kerbside.
    const stone = [0.82, 0.79, 0.74], red = [0.66, 0.2, 0.16];
    const curb = (ax, az, bx, bz) => {
      const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
      const parts = [[0, 9, rnd.chance(0.65)], [9, len - 9, false], [len - 9, len, rnd.chance(0.65)]];
      for (const [s, e, isRed] of parts) {
        const c = (s + e) / 2;
        ch.opaque.box(ax + dx * c, 0.085, az + dz * c, Math.abs(dx) > 0.5 ? e - s : 0.3, 0.17, Math.abs(dz) > 0.5 ? e - s : 0.3,
          mat(L.white, isRed ? red : stone), { skip: 'bottom' });
      }
    };
    curb(x0, z0 + 0.15, x1, z0 + 0.15);
    curb(x0, z1 - 0.15, x1, z1 - 0.15);
    curb(x0 + 0.15, z0, x0 + 0.15, z1);
    curb(x1 - 0.15, z0, x1 - 0.15, z1);
  }

  // Street trees, lamps and small furniture on the sidewalk of each side.
  function dressStreet(r, bx, bz, kind) {
    const sides = [
      { road: roadsZ[bz], out: [0, -1], a: [r.x0, r.z0], d: [1, 0], len: r.x1 - r.x0, i: 0 },
      { road: roadsZ[bz + 1], out: [0, 1], a: [r.x0, r.z1], d: [1, 0], len: r.x1 - r.x0, i: 1 },
      { road: roadsX[bx], out: [-1, 0], a: [r.x0, r.z0], d: [0, 1], len: r.z1 - r.z0, i: 2 },
      { road: roadsX[bx + 1], out: [1, 0], a: [r.x1, r.z0], d: [0, 1], len: r.z1 - r.z0, i: 3 },
    ];
    for (const s of sides) {
      const at = (t, inset) => [s.a[0] + s.d[0] * t - s.out[0] * inset, s.a[1] + s.d[1] * t - s.out[1] * inset];
      const boulevard = s.road === roadsX[BOULEVARD];
      const spacing = boulevard ? 11 : kind === 'residential' ? 17 : 15;
      let n = 0;
      for (let t = 10; t <= s.len - 10; t += spacing, n++) {
        const [x, z] = at(t + rnd.range(-0.6, 0.6), 1.3);
        if (boulevard) {
          if (n % 2 === 0) tree(rnd.chance(0.7) ? 'palmDate' : 'palmTall', x, 0.15, z, rnd.range(0.9, 1.1));
          else tree(rnd.chance(0.5) ? 'leafy' : 'round', x, 0.15, z, rnd.range(0.9, 1.15));
        } else if (kind === 'residential') {
          tree('palmFan', x, 0.15, z, rnd.range(0.85, 1.2));
        } else if (kind === 'beach') {
          tree('palmTall', x, 0.15, z, rnd.range(0.9, 1.15));
        } else if (rnd.chance(0.82)) {
          tree(rnd.pick(['leafy', 'round', 'leafy', 'palmDate']), x, 0.15, z, rnd.range(0.85, 1.1));
        }
        if (n % 2 === 1 || !boulevard) {
          const gx = x + s.d[0] * 1.6, gz = z + s.d[1] * 1.6;
          if (rnd.chance(0.3)) tree('bush', gx, 0.15, gz, rnd.range(0.8, 1.1));
        }
      }
      // Lamps lean over the road.
      const yaw = Math.atan2(s.out[0], s.out[1]);
      for (let t = 16; t <= s.len - 14; t += 30) {
        const [x, z] = at(t + 2.6, 0.75);
        prop('lamp', x, 0.15, z, yaw);
        post(x, z, 0.18);
      }
      const corner = at(6.2, 1.4);
      prop('trash', corner[0], 0.15, corner[1], yaw);
      post(corner[0], corner[1], 0.35);
      if (rnd.chance(0.5)) {
        const [x, z] = at(s.len - 7.5, 0.8);
        prop('hydrant', x, 0.15, z, yaw);
        post(x, z, 0.25);
      }
      if (boulevard && rnd.chance(0.6)) {
        const [x, z] = at(s.len / 2 + rnd.range(-8, 8), 2.9);
        prop('bench', x, 0.15, z, yaw);
        colliders.push({ x, z, hw: 0.45, hd: 0.9 });
      }
      if (boulevard && bz % 3 === 1) {
        const [x, z] = at(s.len / 2 + 14, 1.6);
        prop('busStop', x, 0.15, z, yaw);
        colliders.push({ x, z, hw: 0.8, hd: 2.0 });
      }
    }
  }

  // Parked cars in the shoulder of the boulevard.
  function boulevardParking() {
    const road = roadsX[BOULEVARD];
    for (let j = 0; j < NZ; j++) {
      const a0 = roadsZ[j].c + roadsZ[j].half + 9, a1 = roadsZ[j + 1].c - roadsZ[j + 1].half - 9;
      for (let z = a0; z < a1; z += 6.2) {
        for (const side of [-1, 1]) {
          // Keep the start line clear.
          if (rnd.chance(0.26) && !(j < 2 && side < 0 && z < -250)) park(road.c + side * 11.4, z, side < 0 ? 0 : Math.PI);
        }
      }
    }
  }

  // ------------------------------------------------------------- buildings
  function wall(mesh, ax, az, bx, bz, y0, y1, nx, nz, fac, color) {
    const len = Math.hypot(bx - ax, bz - az);
    const u = Math.max(1, Math.round(len / fac.bayW)) / fac.bays;
    const v = (y1 - y0) / fac.tileH;
    mesh.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [nx, 0, nz], mat(fac.layer, color),
      [[0, v], [u, v], [u, 0], [0, 0]]);
  }

  const SIDES = {
    xn: r => [r.x0, r.z0, r.x0, r.z1, -1, 0], xp: r => [r.x1, r.z1, r.x1, r.z0, 1, 0],
    zn: r => [r.x1, r.z0, r.x0, r.z0, 0, -1], zp: r => [r.x0, r.z1, r.x1, r.z1, 0, 1],
  };

  function walls(mesh, r, y0, y1, fac, color, skip) {
    for (const [name, f] of Object.entries(SIDES)) {
      if (skip && skip.includes(name)) continue;
      const [ax, az, bx, bz, nx, nz] = f(r);
      wall(mesh, ax, az, bx, bz, y0, y1, nx, nz, fac, color);
    }
  }

  const grow = (r, d) => ({ x0: r.x0 - d, x1: r.x1 + d, z0: r.z0 - d, z1: r.z1 + d });
  const slab = (mesh, r, y, h, m, tile) =>
    mesh.box((r.x0 + r.x1) / 2, y + h / 2, (r.z0 + r.z1) / 2, r.x1 - r.x0, h, r.z1 - r.z0, m, { tile: tile || 0 });

  function parapet(mesh, r, y, color) {
    const m = mat(L.stucco, color), cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, w = r.x1 - r.x0, d = r.z1 - r.z0;
    mesh.box(cx, y + 0.45, r.z0 + 0.14, w, 0.9, 0.28, m);
    mesh.box(cx, y + 0.45, r.z1 - 0.14, w, 0.9, 0.28, m);
    mesh.box(r.x0 + 0.14, y + 0.45, cz, 0.28, 0.9, d - 0.56, m);
    mesh.box(r.x1 - 0.14, y + 0.45, cz, 0.28, 0.9, d - 0.56, m);
    mesh.ground(r.x0 + 0.28, r.z0 + 0.28, r.x1 - 0.28, r.z1 - 0.28, y + 0.05, mat(L.roofGravel, [0.85, 0.82, 0.78]), 6);
  }

  function rooftop(mesh, r, y) {
    const w = r.x1 - r.x0, d = r.z1 - r.z0;
    const n = rnd.int(1, 4);
    for (let i = 0; i < n; i++) {
      const x = r.x0 + rnd.range(2, w - 2), z = r.z0 + rnd.range(2, d - 2);
      mesh.box(x, y + 0.55, z, rnd.range(1.2, 2.6), 1.1, rnd.range(1.2, 2.2), mat(L.chrome, [0.6, 0.6, 0.62]));
    }
    if (rnd.chance(0.5)) mesh.box(r.x0 + w * 0.3, y + 1.4, r.z0 + d * 0.65, 3.2, 2.8, 3.6, mat(L.stucco, [0.8, 0.76, 0.7]));
  }

  // Hip roof in terracotta tiles over a rectangle.
  function hipRoof(mesh, r, y, rise, color) {
    const m = mat(L.roofTile, color || [1, 1, 1]);
    const w = r.x1 - r.x0, d = r.z1 - r.z0, along = w >= d;
    const inset = Math.min(w, d) / 2;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const a = along ? [r.x0 + inset, y + rise, cz] : [cx, y + rise, r.z0 + inset];
    const b = along ? [r.x1 - inset, y + rise, cz] : [cx, y + rise, r.z1 - inset];
    const c00 = [r.x0, y, r.z0], c10 = [r.x1, y, r.z0], c11 = [r.x1, y, r.z1], c01 = [r.x0, y, r.z1];
    const face = pts => {
      const n = vnorm(vcross(vsub(pts[1], pts[0]), vsub(pts[2], pts[0])));
      const up = n[1] < 0 ? vmul(n, -1) : n;
      const uv = pts.map(p => [(Math.abs(up[0]) > Math.abs(up[2]) ? p[2] : p[0]) / 5, -(p[1] * 2.2) / 5]);
      for (let i = 1; i < pts.length - 1; i++) mesh.tri(pts[0], pts[i], pts[i + 1], up, up, up, uv[0], uv[i], uv[i + 1], m);
    };
    if (along) {
      face([c00, c10, b, a]);
      face([c11, c01, a, b]);
      face([c10, c11, b]);
      face([c01, c00, a]);
    } else {
      face([c10, c11, b, a]);
      face([c01, c00, a, b]);
      face([c00, c10, a]);
      face([c11, c01, b]);
    }
  }

  // Storefront ground floor with awnings and shop signs on one side.
  function shopSide(mesh, r, side, trim) {
    const [ax, az, bx, bz, nx, nz] = SIDES[side](r);
    const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len;
    const shops = Math.max(1, Math.round(len / 4));
    const u0 = rnd.int(0, 2) / 3;
    mesh.quad([ax, 0.15, az], [bx, 0.15, bz], [bx, 4.4, bz], [ax, 4.4, az], [nx, 0, nz], mat(L.storefront),
      [[u0, 1], [u0 + shops / 3, 1], [u0 + shops / 3, 0], [u0, 0]]);
    const bay = len / shops;
    const awningColours = [[0.62, 0.12, 0.1], [0.08, 0.36, 0.32], [0.12, 0.18, 0.4], [0.72, 0.42, 0.1], [0.14, 0.14, 0.14]];
    for (let i = 0; i < shops; i++) {
      const s = i * bay + 0.25, e = (i + 1) * bay - 0.25;
      const P = (t, out, y) => [ax + dx * t + nx * out, y, az + dz * t + nz * out];
      if (rnd.chance(0.55)) {
        const m = mat(L.awning, rnd.pick(awningColours));
        const slope = vnorm([nx * 0.6, 1.4, nz * 0.6]);
        const u = (e - s) / 1.8;
        mesh.quad(P(s, 1.35, 2.95), P(e, 1.35, 2.95), P(e, 0.02, 3.62), P(s, 0.02, 3.62), slope, m, [[0, 1], [u, 1], [u, 0], [0, 0]]);
        mesh.quad(P(s, 0.02, 3.6), P(e, 0.02, 3.6), P(e, 1.33, 2.93), P(s, 1.33, 2.93), vmul(slope, -1), m, [[0, 1], [u, 1], [u, 0], [0, 0]]);
        mesh.quad(P(s, 1.36, 2.62), P(e, 1.36, 2.62), P(e, 1.36, 2.95), P(s, 1.36, 2.95), [nx, 0, nz], m, [[0, 1], [u, 1], [u, 0], [0, 0]]);
      }
      if (rnd.chance(0.7)) {
        const idx = rnd.int(0, 15), tx = (idx % 2) * 0.5, ty = Math.floor(idx / 2) * 0.125;
        const c = (s + e) / 2, hw = bay * 0.445;
        mesh.quad(P(c - hw, 0.09, 3.63), P(c + hw, 0.09, 3.63), P(c + hw, 0.09, 4.39), P(c - hw, 0.09, 4.39), [nx, 0, nz],
          mat(L.signs), [[tx, ty + 0.125], [tx + 0.5, ty + 0.125], [tx + 0.5, ty], [tx, ty]]);
      }
    }
    // Ledge above the shopfronts.
    const cx = (ax + bx) / 2 + nx * 0.12, cz = (az + bz) / 2 + nz * 0.12;
    mesh.box(cx, 4.55, cz, Math.abs(dx) * len + Math.abs(nx) * 0.3, 0.3, Math.abs(dz) * len + Math.abs(nz) * 0.3, mat(L.stucco, trim));
  }

  function building(ch, r, floors, style, shopSides) {
    const mesh = ch.opaque, fac = FACADE[style], tint = rnd.pick(TINTS[style]), trim = rnd.pick(TRIM);
    const base = shopSides.length ? 4.7 : 0.15;
    const top = base + floors * fac.floorH;
    walls(mesh, r, base, top, fac, tint);
    if (shopSides.length) {
      for (const side of Object.keys(SIDES)) {
        if (shopSides.includes(side)) shopSide(mesh, r, side, trim);
        else {
          const [ax, az, bx, bz, nx, nz] = SIDES[side](r);
          mesh.quad([ax, 0.15, az], [bx, 0.15, bz], [bx, base, bz], [ax, base, az], [nx, 0, nz], mat(L.stucco, vmul(trim, 0.92)));
        }
      }
    }
    slab(mesh, grow(r, 0.3), top, 0.35, mat(L.stucco, trim));
    if (style === 'spanish' && floors <= 4 && rnd.chance(0.7)) {
      hipRoof(mesh, grow(r, 0.55), top + 0.35, 2.4);
    } else {
      parapet(mesh, r, top + 0.35, trim);
      rooftop(mesh, r, top + 0.35);
    }
    solid(r.x0, r.z0, r.x1, r.z1);
    shapes.push({ type: 'building', ...r, tall: floors > 8 });
    return top + 0.35;
  }

  function billboard(ch, x, y, z, yaw) {
    const m = ch.opaque, idx = rnd.int(0, 3);
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    const n = [s, 0, c];
    const v0 = idx * 0.25, v1 = v0 + 0.25;
    m.quad(P(-4.8, 1.8, 0.16), P(4.8, 1.8, 0.16), P(4.8, 4.4, 0.16), P(-4.8, 4.4, 0.16), n, mat(L.billboards), [[0, v1], [1, v1], [1, v0], [0, v0]]);
    m.box(x, y + 3.1, z, 9.9, 2.9, 0.24, mat(L.chrome, [0.22, 0.22, 0.24]), { yaw });
    for (const lx of [-3.4, 3.4]) {
      const p = P(lx, 0, -0.2);
      m.box(p[0], y + 0.9, p[2], 0.22, 1.8, 0.22, mat(L.chrome, [0.3, 0.3, 0.32]), { yaw });
    }
  }

  function commercialBlock(ch, bx, r) {
    const inner = { x0: r.x0 + WALK, x1: r.x1 - WALK, z0: r.z0 + WALK, z1: r.z1 - WALK };
    const onPlus = bx === BOULEVARD - 1; // boulevard lies on the +x side
    const depth = 17;
    const front = onPlus ? [inner.x1 - depth, inner.x1] : [inner.x0, inner.x0 + depth];
    const side = onPlus ? 'xp' : 'xn';
    let z = inner.z0;
    while (z < inner.z1 - 8) {
      let len = rnd.range(13, 23);
      if (inner.z1 - (z + len) < 10) len = inner.z1 - z;
      const lot = { x0: front[0], x1: front[1], z0: z, z1: z + len };
      const shops = [side];
      if (z === inner.z0) shops.push('zn');
      if (z + len >= inner.z1 - 0.01) shops.push('zp');
      const style = rnd.pick(['spanish', 'spanish', 'spanish', 'stucco', 'stucco', 'deco']);
      const floors = style === 'deco' ? rnd.int(2, 5) : rnd.int(1, 3);
      const top = building(ch, lot, floors, style, shops);
      if (rnd.chance(0.28) && floors < 4) {
        billboard(ch, (lot.x0 + lot.x1) / 2, top + (style === 'spanish' ? 1.2 : 0), (lot.z0 + lot.z1) / 2,
          rnd.pick([Math.PI, onPlus ? Math.PI / 2 : -Math.PI / 2]));
      }
      z += len + (rnd.chance(0.2) ? 3 : 0.05);
    }
    // Taller blocks (or a car park) behind the shop street.
    const back = onPlus ? [inner.x0, inner.x1 - depth - 5] : [inner.x0 + depth + 5, inner.x1];
    const mid = (inner.z0 + inner.z1) / 2;
    for (const [z0, z1] of [[inner.z0, mid - 3], [mid + 3, inner.z1]]) {
      if (rnd.chance(0.2)) {
        parkingArea(ch, { x0: back[0], x1: back[1], z0, z1 });
        continue;
      }
      const w = back[1] - back[0];
      const style = rnd.pick(['deco', 'stucco', 'spanish', 'modern', 'glass']);
      const lot = { x0: back[0] + rnd.range(0, 4), x1: back[0] + w - rnd.range(0, 4), z0, z1: z1 - rnd.range(0, 3) };
      building(ch, lot, rnd.int(3, 8), style, []);
    }
  }

  function midriseBlock(ch, r) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const lx = cx + sx * 15.5, lz = cz + sz * 15.5;
      if (rnd.chance(0.12)) {
        for (let i = 0; i < 4; i++) tree(rnd.pick(['leafy', 'round', 'palmDate']), lx + rnd.range(-10, 10), 0.15, lz + rnd.range(-10, 10), rnd.range(0.9, 1.2));
        continue;
      }
      const w = rnd.range(21, 27), d = rnd.range(21, 27);
      const ox = sx * (27 - w) / 2 + sx * 2, oz = sz * (27 - d) / 2 + sz * 2;
      const lot = { x0: lx + ox - w / 2, x1: lx + ox + w / 2, z0: lz + oz - d / 2, z1: lz + oz + d / 2 };
      const style = rnd.pick(['spanish', 'stucco', 'deco', 'modern', 'stucco', 'spanish', 'glass']);
      const floors = style === 'glass' ? rnd.int(8, 14) : rnd.int(2, 9);
      const shops = rnd.chance(0.55) ? [sx < 0 ? 'xn' : 'xp', sz < 0 ? 'zn' : 'zp'] : [];
      building(ch, lot, floors, style, shops);
    }
  }

  // Tower with a podium, stepped setbacks and a roof spire.
  function tower(ch, x, z, w, d, floors, style) {
    const mesh = ch.opaque, fac = FACADE[style], tint = rnd.pick(TINTS[style]), trim = rnd.pick(TRIM);
    const r = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
    const pr = grow(r, 2.2);
    walls(mesh, pr, 0.15, 8.5, FACADE.modern, [0.96, 0.92, 0.86]);
    slab(mesh, grow(pr, 0.35), 8.5, 0.6, mat(L.stucco, trim));
    let y = 9.1, rect = r;
    const tiers = [[0.58, 0], [0.27, 0.11], [0.15, 0.2]];
    for (const [share, shrink] of tiers) {
      const n = Math.max(2, Math.round(floors * share));
      rect = { x0: r.x0 + w * shrink, x1: r.x1 - w * shrink, z0: r.z0 + d * shrink, z1: r.z1 - d * shrink };
      walls(mesh, rect, y, y + n * fac.floorH, fac, tint);
      y += n * fac.floorH;
      slab(mesh, grow(rect, 0.3), y, 0.7, mat(L.stucco, style === 'glass' ? [0.7, 0.72, 0.75] : trim));
      y += 0.7;
    }
    slab(mesh, grow(rect, -w * 0.08), y, 3.2, mat(L.chrome, [0.55, 0.57, 0.6]));
    if (rnd.chance(0.6)) mesh.cylinder(x, y + 3.2, z, 0.5, 0.1, rnd.range(10, 24), 8, mat(L.chrome, [0.75, 0.75, 0.78]));
    solid(pr.x0, pr.z0, pr.x1, pr.z1);
    shapes.push({ type: 'building', ...pr, tall: true });
  }

  // The landmark round tower.
  function roundTower(ch, x, z, radius, floors) {
    const mesh = ch.opaque, fac = FACADE.glass, sides = 24;
    const ring = (rad, y, y1, facade, color) => {
      const circumference = TAU * rad;
      const u = Math.round(circumference / facade.bayW) / facade.bays / sides;
      for (let k = 0; k < sides; k++) {
        const a = k / sides * TAU, b = (k + 1) / sides * TAU;
        const pa = [x + Math.cos(a) * rad, z + Math.sin(a) * rad], pb = [x + Math.cos(b) * rad, z + Math.sin(b) * rad];
        const na = [Math.cos(a), 0, Math.sin(a)], nb = [Math.cos(b), 0, Math.sin(b)];
        const v = (y1 - y) / facade.tileH;
        const m = mat(facade.layer, color);
        mesh.tri([pa[0], y, pa[1]], [pb[0], y, pb[1]], [pb[0], y1, pb[1]], na, nb, nb, [k * u, v], [(k + 1) * u, v], [(k + 1) * u, 0], m);
        mesh.tri([pa[0], y, pa[1]], [pb[0], y1, pb[1]], [pa[0], y1, pa[1]], na, nb, na, [k * u, v], [(k + 1) * u, 0], [k * u, 0], m);
      }
    };
    const stone = mat(L.stucco, [0.93, 0.9, 0.85]);
    let y = 0.15, rad = radius;
    ring(rad + 2, y, 10, FACADE.deco, [1.05, 1.02, 0.96]);
    y = 10;
    mesh.cylinder(x, y, z, rad + 2.4, rad + 2.4, 0.8, sides, stone);
    y += 0.8;
    for (const [share, scale] of [[0.62, 1], [0.24, 0.84], [0.14, 0.66]]) {
      rad = radius * scale;
      const h = Math.round(floors * share) * fac.floorH;
      ring(rad, y, y + h, fac, [0.95, 1.0, 1.06]);
      y += h;
      mesh.cylinder(x, y, z, rad + 0.5, rad + 0.5, 1.2, sides, stone);
      y += 1.2;
    }
    mesh.cylinder(x, y, z, rad * 0.75, rad * 0.55, 8, sides, mat(L.chrome, [0.82, 0.84, 0.86]));
    mesh.cylinder(x, y + 8, z, 0.7, 0.12, 22, 8, mat(L.chrome, [0.7, 0.7, 0.72]));
    solid(x - radius - 2, z - radius - 2, x + radius + 2, z + radius + 2);
    shapes.push({ type: 'building', x0: x - radius, x1: x + radius, z0: z - radius, z1: z + radius, tall: true });
  }

  function downtownBlock(ch, bx, bz, r) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    if (bx === 3 && bz === 8) return roundTower(ch, cx + 8, cz, 19, 58);
    if (bx === 4 && bz === 9) return tower(ch, cx - 6, cz, 30, 30, 52, 'glass');
    const lots = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const main = rnd.int(0, 3);
    lots.forEach(([sx, sz], i) => {
      const x = cx + sx * 15.5, z = cz + sz * 15.5;
      if (i === main) {
        const style = rnd.pick(['glass', 'glass', 'deco', 'modern']);
        tower(ch, x, z, rnd.range(20, 24), rnd.range(20, 24), rnd.int(bz > 6 ? 24 : 16, bz > 6 ? 42 : 28), style);
      } else if (rnd.chance(0.2)) {
        for (let k = 0; k < 3; k++) tree('palmDate', x + rnd.range(-9, 9), 0.15, z + rnd.range(-9, 9), 1.1);
        for (let k = 0; k < 4; k++) tree('bush', x + rnd.range(-9, 9), 0.15, z + rnd.range(-9, 9), 1.3);
      } else {
        const w = rnd.range(21, 25), d = rnd.range(21, 25);
        const style = rnd.pick(['deco', 'modern', 'glass', 'stucco']);
        const lot = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
        building(ch, lot, rnd.int(5, 14), style, rnd.chance(0.5) ? [sx < 0 ? 'xn' : 'xp', sz < 0 ? 'zn' : 'zp'] : []);
      }
    });
  }

  // Small house with a tiled roof. `dir` is +1 when the street is on +x.
  function house(ch, x, z, dir) {
    const mesh = ch.opaque;
    const w = rnd.range(9, 11.5), d = rnd.range(9.5, 12), h = rnd.chance(0.3) ? 5.8 : 3.3;
    const paint = rnd.pick([[0.95, 0.9, 0.8], [0.9, 0.72, 0.56], [0.78, 0.85, 0.86], [0.95, 0.95, 0.92], [0.86, 0.66, 0.5], [0.82, 0.8, 0.62]]);
    const r = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
    for (const f of Object.values(SIDES)) {
      const [ax, az, bx, bz, nx, nz] = f(r);
      mesh.quad([ax, 0.15, az], [bx, 0.15, bz], [bx, h, bz], [ax, h, az], [nx, 0, nz], mat(L.stucco, paint),
        [[0, h / 3], [4, h / 3], [4, 0], [0, 0]]);
    }
    hipRoof(mesh, grow(r, 0.6), h, rnd.range(1.6, 2.4), rnd.pick([[1, 1, 1], [0.8, 0.75, 0.75], [0.65, 0.7, 0.75]]));
    const front = dir > 0 ? r.x1 : r.x0;
    const glass = mat(L.carGlass, [0.2, 0.25, 0.32]);
    const frame = mat(L.white, [0.93, 0.91, 0.86]);
    for (let floor = 0; floor < (h > 4 ? 2 : 1); floor++) {
      for (const off of [-d * 0.3, d * 0.3]) {
        const y = 1.75 + floor * 2.5;
        mesh.box(front + dir * 0.02, y, z + off, 0.08, 1.35, 1.75, frame);
        mesh.box(front + dir * 0.06, y, z + off, 0.06, 1.15, 1.55, glass);
        mesh.box(front + dir * 0.1, y, z + off, 0.04, 1.15, 0.07, frame);
      }
    }
    mesh.box(front + dir * 0.03, 1.3, z, 0.1, 2.3, 1.1, mat(L.barkTree, [0.85, 0.5, 0.35]));
    mesh.box(front + dir * 0.7, 2.7, z, 1.4, 0.14, 2.0, mat(L.roofTile));
    if (rnd.chance(0.5)) mesh.box(x - dir * 2, h + 1.6, z + d * 0.2, 0.8, 1.8, 0.8, mat(L.stucco, [0.7, 0.45, 0.35]));
    solid(r.x0, r.z0, r.x1, r.z1);
    shapes.push({ type: 'building', ...r });
  }

  function residentialBlock(ch, r) {
    const cx = (r.x0 + r.x1) / 2, depth = (r.z1 - r.z0 - WALK * 2) / 3;
    for (const dir of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const z = r.z0 + WALK + depth * (k + 0.5);
        const street = dir > 0 ? r.x1 - WALK : r.x0 + WALK;
        const hx = street - dir * 14;
        house(ch, hx, z - 2.2, dir);
        // Driveway with a car, front hedge and a garden tree.
        const driveZ = z + 6.4;
        ch.opaque.ground(Math.min(street, hx - dir * 3), driveZ - 1.7, Math.max(street, hx - dir * 3), driveZ + 1.7, 0.165,
          mat(L.sidewalk, [0.75, 0.72, 0.7]), 6);
        if (rnd.chance(0.55)) park(street - dir * rnd.range(4, 8), driveZ, dir > 0 ? Math.PI / 2 : -Math.PI / 2, undefined, 0.15);
        for (let b = -8; b <= 2; b += 2.2) tree('bush', street - dir * 0.9, 0.15, z + b, rnd.range(0.75, 0.95));
        if (rnd.chance(0.55)) tree(rnd.pick(['leafy', 'round', 'palmDate']), street - dir * 5, 0.15, z + rnd.range(0, 2), rnd.range(0.75, 1));
        if (rnd.chance(0.4)) tree('agave', street - dir * 3.2, 0.15, z - 6.5, rnd.range(0.8, 1.2));
      }
      for (let k = 0; k < 3; k++) {
        tree(rnd.pick(['leafy', 'palmFan', 'round']), cx + rnd.range(-3, 3), 0.15, r.z0 + WALK + depth * (k + 0.5) + rnd.range(-4, 4), rnd.range(0.8, 1.2));
      }
    }
  }

  function parkBlock(ch, r) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, mesh = ch.opaque;
    const path = mat(L.sidewalk, [1, 0.94, 0.84]);
    mesh.ground(r.x0 + WALK, cz - 3, r.x1 - WALK, cz + 3, 0.165, path, 6);
    mesh.ground(cx - 3, r.z0 + WALK, cx + 3, cz - 3, 0.165, path, 6);
    mesh.ground(cx - 3, cz + 3, cx + 3, r.z1 - WALK, 0.165, path, 6);
    const stone = mat(L.stucco, [0.93, 0.88, 0.78]);
    mesh.cylinder(cx, 0.15, cz, 7, 6.6, 0.8, 24, stone, { cap: false });
    mesh.cylinder(cx, 0.15, cz, 6.2, 6.2, 0.62, 24, stone, { capMat: mat(L.water) });
    mesh.cylinder(cx, 0.15, cz, 1.1, 0.8, 2.4, 16, stone);
    mesh.cylinder(cx, 2.5, cz, 2.1, 2.3, 0.35, 20, stone, { capMat: mat(L.water) });
    mesh.cylinder(cx, 2.8, cz, 0.4, 0.15, 1.3, 10, stone);
    colliders.push({ x: cx, z: cz, r: 7.1 });
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU + 0.39;
      const x = cx + Math.cos(a) * 10.5, z = cz + Math.sin(a) * 10.5;
      prop('bench', x, 0.15, z, Math.atan2(cx - x, cz - z));
      colliders.push({ x, z, r: 0.7 });
    }
    for (let i = 0; i < 46; i++) {
      const x = rnd.range(r.x0 + WALK + 2, r.x1 - WALK - 2), z = rnd.range(r.z0 + WALK + 2, r.z1 - WALK - 2);
      if (Math.abs(x - cx) < 5 || Math.abs(z - cz) < 5 || Math.hypot(x - cx, z - cz) < 12) continue;
      tree(rnd.pick(['leafy', 'round', 'leafy', 'palmDate', 'palmTall', 'bush', 'agave']), x, 0.15, z, rnd.range(0.85, 1.25));
    }
    shapes.push({ type: 'park', ...r });
  }

  function parkingArea(ch, a) {
    ch.opaque.ground(a.x0, a.z0, a.x1, a.z1, 0.165, mat(L.asphalt, [0.95, 0.93, 0.9]), 7);
    for (let z = a.z0 + 3; z + 2.8 < a.z1; z += 7.4) {
      for (let x = a.x0 + 1; x + 2.7 < a.x1; x += 2.9) {
        ch.decals.ground(x, z - 2.4, x + 0.12, z + 2.4, 0.17, PAINT);
        if (rnd.chance(0.45)) park(x + 1.5, z, rnd.chance(0.5) ? 0 : Math.PI, undefined, 0.165);
      }
    }
  }

  function parkingBlock(ch, r) {
    const a = { x0: r.x0 + WALK, x1: r.x1 - WALK, z0: r.z0 + WALK, z1: r.z1 - WALK };
    parkingArea(ch, a);
    for (let x = a.x0 + 4; x < a.x1; x += 9) {
      tree('palmDate', x, 0.15, r.z0 + WALK + 0.2, 0.9);
      tree('bush', x + 4, 0.15, r.z1 - WALK - 0.2, 1.1);
    }
    shapes.push({ type: 'lot', ...r });
  }

  function gasBlock(ch, r) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, mesh = ch.opaque;
    const white = mat(L.stucco, [0.97, 0.96, 0.93]), red = mat(L.white, [0.8, 0.14, 0.1]);
    mesh.box(cx - 5, 5.3, cz - 4, 26, 0.9, 16, white);
    mesh.box(cx - 5, 4.9, cz - 4, 26.2, 0.28, 16.2, red);
    for (const [px, pz] of [[-15, -9], [5, -9], [-15, 1], [5, 1]]) {
      mesh.box(cx + px, 2.55, cz + pz, 0.45, 4.8, 0.45, white);
      post(cx + px, cz + pz, 0.35);
    }
    for (const px of [-11, -5, 1]) {
      mesh.box(cx + px, 1.0, cz - 4, 0.8, 1.7, 0.55, red);
      mesh.box(cx + px, 1.45, cz - 4, 0.55, 0.4, 0.58, mat(L.carGlass, [0.2, 0.3, 0.35]));
      mesh.box(cx + px, 0.22, cz - 4, 2.2, 0.14, 1.1, mat(L.sidewalk), { tile: 6 });
      colliders.push({ x: cx + px, z: cz - 4, hw: 0.5, hd: 0.35 });
    }
    building(ch, { x0: cx - 16, x1: cx + 12, z0: cz + 14, z1: cz + 25 }, 1, 'modern', ['zn']);
    mesh.box(cx + 22, 4.5, cz - 20, 0.5, 9, 0.5, mat(L.chrome, [0.5, 0.5, 0.52]));
    mesh.box(cx + 22, 9.8, cz - 20, 4.4, 2.2, 0.6, red);
    const tx = 0.5, ty = 7 * 0.125;
    for (const s of [-1, 1]) {
      mesh.quad([cx + 22 - 2 * s, 9.0, cz - 20 + 0.32 * s], [cx + 22 + 2 * s, 9.0, cz - 20 + 0.32 * s],
        [cx + 22 + 2 * s, 10.6, cz - 20 + 0.32 * s], [cx + 22 - 2 * s, 10.6, cz - 20 + 0.32 * s], [0, 0, s], mat(L.signs),
        [[tx, ty + 0.125], [tx + 0.5, ty + 0.125], [tx + 0.5, ty], [tx, ty]]);
    }
    post(cx + 22, cz - 20, 0.4);
    shapes.push({ type: 'lot', ...r });
  }

  function mosqueBlock(ch, r) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, mesh = ch.opaque;
    const cream = mat(L.stucco, [0.97, 0.93, 0.83]), band = mat(L.stucco, [0.84, 0.72, 0.52]);
    const gold = mat(L.carPaint, [0.93, 0.7, 0.24]);
    const shade = mat(L.carGlass, [0.28, 0.2, 0.14]);
    mesh.box(cx, 6, cz, 40, 11.7, 34, cream, { tile: 6 });
    mesh.box(cx, 12.2, cz, 41.4, 0.8, 35.4, band);
    // Pointed arch windows on all sides.
    const arch = (x, z, nx, nz, w, h, y0) => {
      const tx = -nz, tz = nx;
      const P = (s, y) => [x + tx * s + nx * 0.06, y, z + tz * s + nz * 0.06];
      const n = [nx, 0, nz];
      mesh.quad(P(-w / 2, y0), P(w / 2, y0), P(w / 2, y0 + h), P(-w / 2, y0 + h), n, shade);
      mesh.tri(P(-w / 2, y0 + h), P(w / 2, y0 + h), P(0, y0 + h + w * 0.7), n, n, n, [0, 0], [1, 0], [0.5, 1], shade);
    };
    for (let i = -4; i <= 4; i++) {
      arch(cx + i * 4.2, cz - 17, 0, -1, 2, 4.2, 3);
      arch(cx + i * 4.2, cz + 17, 0, 1, 2, 4.2, 3);
    }
    for (let i = -3; i <= 3; i++) {
      arch(cx - 20, cz + i * 4.4, -1, 0, 2, 4.2, 3);
      arch(cx + 20, cz + i * 4.4, 1, 0, 2, 4.2, 3);
    }
    mesh.cylinder(cx, 12.6, cz, 10.5, 10.5, 3.4, 20, cream);
    mesh.dome(cx, 16, cz, 11, gold, 1.05);
    mesh.cylinder(cx, 27.4, cz, 0.25, 0.05, 3.2, 6, gold);
    for (const [mx, mz] of [[-22, -19], [22, -19], [-22, 19], [22, 19]]) {
      mesh.cylinder(cx + mx, 0.15, cz + mz, 2, 1.7, 30, 16, cream);
      mesh.cylinder(cx + mx, 30.1, cz + mz, 2.6, 2.6, 0.7, 16, band);
      mesh.cylinder(cx + mx, 30.8, cz + mz, 1.35, 1.25, 8, 14, cream);
      mesh.dome(cx + mx, 38.8, cz + mz, 1.8, gold, 1.3);
      mesh.cylinder(cx + mx, 40.9, cz + mz, 0.14, 0.03, 2.2, 5, gold);
      colliders.push({ x: cx + mx, z: cz + mz, r: 2.2 });
    }
    solid(cx - 20, cz - 17, cx + 20, cz + 17);
    for (let i = 0; i < 7; i++) {
      tree('palmDate', cx - 25.5, 0.15, cz - 24 + i * 8, 1);
      tree('palmDate', cx + 25.5, 0.15, cz - 24 + i * 8, 1);
    }
    for (let i = -2; i <= 2; i++) tree('agave', cx + i * 7, 0.15, cz - 25, 1.2);
    shapes.push({ type: 'mosque', ...r });
  }

  function buildBlocks() {
    for (let bx = 0; bx < NX; bx++) {
      for (let bz = 0; bz < NZ; bz++) {
        const r = blockRect(bx, bz), ch = chunk(bx, bz), kind = district(bx, bz);
        sidewalks(ch, r, kind);
        dressStreet(r, bx, bz, kind);
        if (kind === 'commercial') commercialBlock(ch, bx, r);
        else if (kind === 'midrise') midriseBlock(ch, r);
        else if (kind === 'downtown') downtownBlock(ch, bx, bz, r);
        else if (kind === 'residential') residentialBlock(ch, r);
        else if (kind === 'park') parkBlock(ch, r);
        else if (kind === 'parking') parkingBlock(ch, r);
        else if (kind === 'gas') gasBlock(ch, r);
        else if (kind === 'mosque') mosqueBlock(ch, r);
      }
    }
    // Median planting along the boulevard and Grand Avenue.
    const main = roadsX[BOULEVARD];
    for (let j = 0; j < NZ; j++) {
      const a0 = roadsZ[j].c + roadsZ[j].half, a1 = roadsZ[j + 1].c - roadsZ[j + 1].half;
      for (let z = a0 + 9, n = 0; z < a1 - 8; z += 9, n++) {
        if (n % 2 === 0) tree(n % 4 === 0 ? 'palmDate' : 'palmTall', main.c, 0.2, z, rnd.range(0.95, 1.15));
        else {
          tree(rnd.chance(0.5) ? 'agave' : 'bush', main.c + rnd.range(-0.5, 0.5), 0.2, z, rnd.range(0.9, 1.2));
          tree('bush', main.c + rnd.range(-0.7, 0.7), 0.2, z + 2.4, rnd.range(0.6, 0.9));
        }
        tree('bush', main.c + rnd.range(-0.8, 0.8), 0.2, z + 4.6, rnd.range(0.55, 0.85));
      }
    }
    const grand = roadsZ[3];
    for (let i = 0; i < NX; i++) {
      const a0 = roadsX[i].c + roadsX[i].half, a1 = roadsX[i + 1].c - roadsX[i + 1].half;
      for (let x = a0 + 10; x < a1 - 9; x += 8) tree(rnd.chance(0.3) ? 'agave' : 'bush', x, 0.2, grand.c, rnd.range(0.6, 0.85));
    }
  }

  // Traffic signals on the far side of each approach.
  function buildSignals() {
    for (let i = 0; i <= NX; i++) {
      for (let j = 0; j <= NZ; j++) {
        const rx = roadsX[i], rz = roadsZ[j];
        if (!rx.lights && !rz.lights) continue;
        // Approach heading, and where the pole stands.
        const approaches = [
          { h: 0, axis: 0, x: rx.c - rx.half - 0.8, z: rz.c + rz.half + 0.9, arm: rx.half - rx.lanes[0] + 1.4 },
          { h: Math.PI, axis: 0, x: rx.c + rx.half + 0.8, z: rz.c - rz.half - 0.9, arm: rx.half - rx.lanes[0] + 1.4 },
          { h: Math.PI / 2, axis: 1, x: rx.c + rx.half + 0.9, z: rz.c + rz.half + 0.8, arm: rz.half - rz.lanes[0] + 1.4 },
          { h: -Math.PI / 2, axis: 1, x: rx.c - rx.half - 0.9, z: rz.c - rz.half - 0.8, arm: rz.half - rz.lanes[0] + 1.4 },
        ];
        for (const a of approaches) {
          if ((a.h === 0 && j === 0) || (a.h === Math.PI && j === NZ) || (a.h > 1 && a.h < 2 && i === 0) || (a.h < 0 && i === NX)) continue;
          // The arm reaches from the pole towards the road centre (the driver's left).
          const left = [Math.cos(a.h), -Math.sin(a.h)];
          prop('signalPole', a.x, 0.15, a.z, a.h, null, 1);
          prop('signalArm', a.x, 0.15, a.z, a.h, null, 1).arm = a.arm;
          post(a.x, a.z, 0.3);
          const head = d => [a.x + left[0] * d - Math.sin(a.h) * 0.24, a.z + left[1] * d - Math.cos(a.h) * 0.24];
          for (const d of [a.arm, a.arm * 0.45]) {
            const [hx, hz] = head(d);
            prop('signalHead', hx + Math.sin(a.h) * 0.24, 5.55, hz + Math.cos(a.h) * 0.24, a.h);
            const lenses = [6.02, 5.55, 5.08].map((y, k) =>
              prop('lens', hx, y, hz, a.h, [...[[1, 0.08, 0.04], [1, 0.62, 0.02], [0.05, 1, 0.45]][k], 0]));
            signalHeads.push({ i, j, axis: a.axis, lenses });
          }
        }
      }
    }
  }

  // ------------------------------------------------------------ surroundings
  function hillNoise(x, z) {
    const h = (a, b) => {
      const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const vn = (px, pz) => {
      const ix = Math.floor(px), iz = Math.floor(pz), fx = px - ix, fz = pz - iz;
      const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
      return lerp(lerp(h(ix, iz), h(ix + 1, iz), u), lerp(h(ix, iz + 1), h(ix + 1, iz + 1), u), v);
    };
    return vn(x / 190, z / 190) * 0.62 + vn(x / 74, z / 74) * 0.28 + vn(x / 31, z / 31) * 0.1;
  }
  function hillHeight(x, z) {
    const r = Math.hypot(x, z);
    const ramp = clamp((r - 700) / 300, 0, 1);
    const sea = clamp((X1 + 60 - x) / 260, 0, 1); // flatten towards the ocean
    return ramp * ramp * (3 - 2 * ramp) * (15 + 150 * hillNoise(x, z)) * sea;
  }

  function surroundings() {
    const shore = X1 + 78;
    const beach = chunk(50, 0);
    beach.opaque.ground(X1, Z0 - 900, X1 + 9, Z1 + 900, 0.02, mat(L.sidewalk, [0.8, 0.74, 0.65]), 6);
    beach.opaque.ground(X1 + 9, Z0 - 900, shore, Z1 + 900, 0.0, mat(L.sand, [0.86, 0.79, 0.68]), 8);
    beach.opaque.ground(shore, Z0 - 2400, X1 + 2600, Z1 + 2400, -0.04, mat(L.water), 10);
    for (let z = Z0 - 300; z < Z1 + 300; z += 17) {
      tree(rnd.chance(0.7) ? 'palmTall' : 'palmFan', X1 + 12 + rnd.range(0, 10), 0, z + rnd.range(-4, 4), rnd.range(0.85, 1.2));
    }
    // Ground beneath and beyond the city, then the hills.
    const land = chunk(51, 0);
    land.opaque.ground(-1700, -1700, X1, Z0, -0.03, mat(L.sand, [0.72, 0.66, 0.5]), 14);
    land.opaque.ground(-1700, Z1, X1, 1700, -0.03, mat(L.sand, [0.72, 0.66, 0.5]), 14);
    land.opaque.ground(-1700, Z0, X0, Z1, -0.03, mat(L.sand, [0.72, 0.66, 0.5]), 14);
    const SEG = 120, RINGS = 16, R0 = 690, R1 = 1750;
    const at = (i, k) => {
      const a = i / SEG * TAU, r = R0 + (R1 - R0) * Math.pow(k / RINGS, 1.25);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      return [x, hillHeight(x, z) - 0.02, z];
    };
    const normalAt = p => {
      const e = 6;
      return vnorm([hillHeight(p[0] - e, p[2]) - hillHeight(p[0] + e, p[2]), 2 * e, hillHeight(p[0], p[2] - e) - hillHeight(p[0], p[2] + e)]);
    };
    const colourAt = p => {
      const n = hillNoise(p[0] * 3.1 + 500, p[2] * 3.1);
      const dry = [0.62, 0.5, 0.33], green = [0.36, 0.4, 0.22];
      return n > 0.52 ? green : dry;
    };
    const hills = chunk(52, 0);
    for (let i = 0; i < SEG; i++) {
      for (let k = 0; k < RINGS; k++) {
        const p = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)];
        if (p.every(q => q[0] > X1 + 80)) continue;
        const n = p.map(normalAt), c = p.map(colourAt);
        const uv = p.map(q => [q[0] / 26, q[2] / 26]);
        const m = mat(L.sand);
        hills.opaque.tri(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], uv[2], m, c[0], c[1], c[2]);
        hills.opaque.tri(p[0], p[2], p[3], n[0], n[2], n[3], uv[0], uv[2], uv[3], m, c[0], c[2], c[3]);
      }
    }
    // Low sprawl filling the land between the grid and the hills.
    for (let n = 0; n < 520; n++) {
      const x = rnd.range(-760, X1 - 20), z = rnd.range(-780, 780);
      if (x > X0 - 26 && z > Z0 - 26 && z < Z1 + 26) continue;
      if (Math.hypot(x, z) > 830) continue;
      const w = rnd.range(12, 30), d = rnd.range(12, 30);
      const style = rnd.pick(['spanish', 'stucco', 'spanish', 'deco']);
      const fac = FACADE[style], floors = rnd.int(1, 5);
      const r = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 };
      const ch = chunk(53, (Math.atan2(z, x) / TAU * 8 + 8) % 8 | 0);
      walls(ch.opaque, r, 0, floors * fac.floorH, fac, rnd.pick(TINTS[style]));
      if (floors < 4) hipRoof(ch.opaque, grow(r, 0.4), floors * fac.floorH, 2.2);
      else ch.opaque.ground(r.x0, r.z0, r.x1, r.z1, floors * fac.floorH, mat(L.roofGravel), 6);
      shapes.push({ type: 'building', ...r });
      if (rnd.chance(0.6)) tree(rnd.pick(['palmFan', 'leafy', 'palmDate']), x + w / 2 + 3, 0, z + rnd.range(-6, 6), rnd.range(0.9, 1.3));
    }
    hillSign(hills.opaque);
  }

  // White block letters on the northern hills.
  function hillSign(mesh) {
    const FONT = {
      S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
      A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
      H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
      R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
    };
    const word = 'SAHRA', cell = 5.2, z = 905;
    const width = word.length * 6 * cell;
    const white = mat(L.white, [1, 0.99, 0.95]);
    [...word].forEach((letter, li) => {
      FONT[letter].forEach((row, ry) => {
        [...row].forEach((bit, cxi) => {
          if (bit !== '1') return;
          // Readable from the city, which looks north (+z): text runs towards -x.
          const x = 150 + width / 2 - (li * 6 + cxi) * cell;
          const base = hillHeight(150 - (li * 6 + 2) * cell + width / 2, z - 6) + 6;
          mesh.box(x, base + (6 - ry) * cell, z, cell, cell, 1.2, white);
        });
      });
    });
  }

  function build() {
    rnd = makeRng(31);
    chunks = new Map();
    colliders = [];
    shapes = [];
    signalHeads = [];
    trees = { palmDate: [], palmTall: [], palmFan: [], leafy: [], round: [], bush: [], agave: [] };
    props = { lamp: [], signalPole: [], signalArm: [], signalHead: [], lens: [], bench: [], trash: [], hydrant: [], busStop: [] };
    parked = { sedan: [], suv: [], pickup: [], coupe: [] };
    buildRoads();
    buildBlocks();
    buildSignals();
    boulevardParking();
    surroundings();
    return { chunks: [...chunks.values()], colliders, trees, props, parked, shapes, signalHeads };
  }

  // Surface height under a point (kerbs and the median are raised).
  function groundHeight(x, z) {
    if (x < X0 || x > X1 || z < Z0 || z > Z1) return 0;
    let onRoadX = null, onRoadZ = null;
    for (const r of roadsX) if (Math.abs(x - r.c) < r.half) { onRoadX = r; break; }
    for (const r of roadsZ) if (Math.abs(z - r.c) < r.half) { onRoadZ = r; break; }
    if (onRoadX && onRoadZ) return 0;
    if (onRoadX) return Math.abs(x - onRoadX.c) < onRoadX.median ? 0.2 : 0;
    if (onRoadZ) return Math.abs(z - onRoadZ.c) < onRoadZ.median ? 0.2 : 0;
    return 0.15;
  }

  return { build, groundHeight, roadsX, roadsZ, NX, NZ, BLOCK, WALK, BOULEVARD, X0, X1, Z0, Z1, blockRect, district, hillHeight };
})();
