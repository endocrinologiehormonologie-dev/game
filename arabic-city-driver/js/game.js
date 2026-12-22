'use strict';
// Game: builds the scene, drives the car, runs the camera, modes and menus.

(() => {
  const $ = id => document.getElementById(id);
  const canvas = $('gl');
  const rnd = makeRng(2024);
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { /* private mode */ } },
  };

  let renderer, built, traffic, crowd;
  const scene = { chunks: [], batches: [], markers: [] };
  const vehicleInstances = [], peopleInstances = [], lamps = [];
  let playerBody, playerWheels;

  // 'loading' -> 'start' -> 'playing' <-> 'paused'
  let state = 'loading';
  let timeTrial = true, muted = false;
  let simTime = 0, lapStart = 0, lapTime = 0, laps = 0, cpIndex = 0;
  let best = parseFloat(store.get('sahra-best-gta', '')) || null;
  let cash = parseFloat(store.get('sahra-cash', '14250')) || 0;
  let quality = store.get('sahra-quality', 'high');
  let checkpoints = [], path = null, pathTimer = 0;

  const SPAWN = { x: -4.4, z: -420, h: 0 };
  const car = {
    x: SPAWN.x, y: 0, z: SPAWN.z, h: SPAWN.h, vx: 0, vz: 0, speed: 0, slip: 0, lastSpeed: 0,
    steer: 0, yawRate: 0, spin: 0, pitch: 0, roll: 0, health: 1, boost: 1, drift: 0, driftIdle: 0, braking: false,
    boosting: false, throttle: 0,
  };
  const keys = {};

  // ------------------------------------------------------------------ scene
  function instance(x, y, z, yaw, scale, tint, cy, r) {
    const data = new Float32Array(16);
    affine(data, 0, x, y, z, yaw, 0, 0, scale, scale, scale);
    data.set(tint, 12);
    return { x, y, z, cy, r, data, hidden: false };
  }

  function batch(meshes, instances, opts) {
    if (!instances.length) return null;
    const levels = meshes.map(m => ({
      mesh: renderer.upload(m, instances.length), data: new Float32Array(instances.length * 16), n: 0,
    }));
    const b = Object.assign({ levels, instances, foliage: false, noShadow: false, drawDist: 0, lodScale: 1, walk: false }, opts);
    scene.batches.push(b);
    return b;
  }

  // Distant stand-in for a car.
  function lowCar(spec) {
    const m = new Mesh();
    const paint = mat(L.carPaint, [1, 1, 1], -1);
    const top = spec.hull[spec.hull.length >> 1][2];
    m.box(0, (spec.bottom + top) / 2, 0, 1.86, top - spec.bottom, spec.length - 0.1, paint, { skip: 'bottom' });
    const z0 = spec.cabin[1][0], z1 = spec.cabin[spec.cabin.length - 2][0];
    const roof = Math.max(...spec.cabin.map(c => c[3]));
    m.box(0, (top + roof) / 2, (z0 + z1) / 2, 1.52, roof - top, z1 - z0, mat(L.carGlass, [0.16, 0.2, 0.25]), { skip: 'bottom' });
    m.box(0, roof + 0.02, (z0 + z1) / 2, 1.42, 0.05, z1 - z0 - 0.2, paint);
    for (const [x, z] of Vehicles.wheelSpots(spec)) {
      m.box(x * 1.05, spec.wheelR, z, 0.26, spec.wheelR * 1.8, spec.wheelR * 1.8, mat(L.white, [0.08, 0.08, 0.09]));
    }
    return m;
  }

  function buildChunks() {
    for (const ch of built.chunks) {
      const a = ch.opaque.bounds(), b = ch.decals.bounds();
      scene.chunks.push({
        min: a.min.map((v, k) => Math.min(v, b.min[k])),
        max: a.max.map((v, k) => Math.max(v, b.max[k])),
        opaque: renderer.upload(ch.opaque),
        decals: ch.decals.count ? renderer.upload(ch.decals) : null,
      });
    }
    built.chunks = null;
  }

  function buildTrees() {
    const models = Props.trees();
    for (const [type, list] of Object.entries(built.trees)) {
      if (!list.length) continue;
      const model = models[type];
      const drawDist = type === 'bush' ? 220 : type === 'agave' ? 260 : 900;
      const make = vary => list.map(p => {
        const v = vary ? rnd.range(0.86, 1.1) : 1;
        const tint = [p.tint[0] * v, p.tint[1] * v * (vary ? rnd.range(0.96, 1.04) : 1), p.tint[2] * v, p.tint[3]];
        return instance(p.x, p.y, p.z, p.yaw, p.s, tint, model.height * 0.55 * p.s, (model.height * 0.6 + model.radius) * p.s + 0.5);
      });
      if (model.near.trunk.count) batch([model.near.trunk, model.far.trunk], make(false), { drawDist });
      batch([model.near.crown, model.far.crown], make(true), { foliage: true, drawDist });
    }
  }

  function buildProps() {
    const models = Props.furniture();
    const info = {
      lamp: { drawDist: 600, cy: 4, r: 5 }, signalPole: { drawDist: 450, cy: 3.2, r: 4 },
      signalArm: { drawDist: 450, cy: 6.3, r: 12 }, signalHead: { drawDist: 450, cy: 0, r: 1.2 },
      lens: { drawDist: 450, cy: 0, r: 0.3, noShadow: true }, bench: { drawDist: 180, cy: 0.5, r: 1.3 },
      trash: { drawDist: 180, cy: 0.5, r: 0.7 }, hydrant: { drawDist: 150, cy: 0.4, r: 0.6 },
      busStop: { drawDist: 320, cy: 1.4, r: 3 },
    };
    for (const [type, list] of Object.entries(built.props)) {
      const { drawDist, cy, r, noShadow } = info[type];
      const instances = list.map(p => {
        const inst = instance(p.x, p.y, p.z, p.yaw, 1, p.tint, cy, r);
        if (type === 'signalArm') affine(inst.data, 0, p.x, p.y, p.z, p.yaw, 0, 0, p.arm, 1, 1);
        if (type === 'lens') p.inst = inst;
        return inst;
      });
      batch([models[type]], instances, { drawDist, noShadow: !!noShadow });
    }
    for (const head of built.signalHeads) lamps.push({ ...head, state: '' });
  }

  const PAINTED = () => mat(L.carPaint, [1, 1, 1], -1);

  function buildParked() {
    for (const [type, list] of Object.entries(built.parked)) {
      const spec = Vehicles.SPECS[type];
      const instances = list.map(p => instance(p.x, p.y, p.z, p.yaw, 1, p.tint, 0.9, 3));
      batch([Vehicles.withWheels(spec, Vehicles.body(spec, PAINTED())), lowCar(spec)], instances, { drawDist: 500, lodScale: 0.6 });
    }
  }

  function buildTraffic() {
    traffic = new Vehicles.Traffic(World, rnd);
    // A few cars placed around the start so the boulevard feels busy.
    traffic.add('suv', 4, 0, 4, 1, 1, 0.55, [0.55, 0.06, 0.05]);
    traffic.add('sedan', 4, 1, 4, 2, 0, 0.25, [0.9, 0.9, 0.88]);
    traffic.add('bus', 4, 1, 4, 2, 1, 0.6, [0.85, 0.36, 0.08]);
    traffic.add('coupe', 4, 2, 4, 1, 0, 0.5, [0.12, 0.25, 0.5]);
    traffic.add('pickup', 4, 1, 4, 0, 1, 0.4, [0.4, 0.42, 0.45]);
    const types = ['sedan', 'sedan', 'sedan', 'suv', 'suv', 'pickup', 'coupe', 'bus'];
    for (let tries = 0; traffic.cars.length < 44 && tries < 800; tries++) {
      const [i, j, ni, nj, lane] = traffic.randomSegment();
      const seg = traffic.segment(i, j, ni, nj);
      const t = rnd.range(0.05, 0.9);
      const [x, z] = traffic.point(seg, lerp(seg.start, seg.end, t), lane);
      if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 45 || traffic.cars.some(c => Math.hypot(c.x - x, c.z - z) < 16)) continue;
      // The nearer the player, the busier the streets.
      if (Math.hypot(x - SPAWN.x, z - SPAWN.z) > 330 && rnd.chance(0.6)) continue;
      traffic.add(rnd.pick(types), i, j, ni, nj, lane, t);
    }
    for (const type of ['sedan', 'suv', 'pickup', 'coupe', 'bus']) {
      const cars = traffic.cars.filter(c => c.type === type);
      const spec = Vehicles.SPECS[type];
      const bus = type === 'bus';
      const near = bus ? Vehicles.withWheels(Vehicles.BUS_SPEC, Vehicles.bus()) : Vehicles.withWheels(spec, Vehicles.body(spec, PAINTED()));
      const far = bus ? near : lowCar(spec);
      const instances = cars.map(c => {
        const inst = instance(c.x, 0, c.z, c.h, 1, c.tint, 1.2, bus ? 6 : 3);
        inst.car = c;
        vehicleInstances.push(inst);
        return inst;
      });
      batch([near, far], instances, { drawDist: 600, lodScale: 0.8 });
    }
  }

  function buildPeople() {
    crowd = new Vehicles.Crowd(World, rnd, 120);
    const looks = [
      [[0.78, 0.56, 0.42], [0.1, 0.07, 0.05], [0.2, 0.25, 0.38]],
      [[0.55, 0.38, 0.28], [0.06, 0.05, 0.04], [0.14, 0.14, 0.16]],
      [[0.86, 0.66, 0.52], [0.36, 0.22, 0.12], [0.58, 0.5, 0.38]],
    ];
    looks.forEach(([skin, hair, pants], v) => {
      const instances = crowd.people.filter(p => p.variant === v).map(p => {
        const inst = instance(p.x, p.y, p.z, p.h, 1, [...p.tint, 0], 0.9, 1.2);
        inst.person = p;
        peopleInstances.push(inst);
        return inst;
      });
      batch([Vehicles.person(skin, hair, pants)], instances, { walk: true, drawDist: 170 });
    });
  }

  function buildPlayer() {
    playerBody = instance(car.x, car.y, car.z, car.h, 1, [1, 1, 1, 0], 0.9, 3.2);
    batch([Vehicles.taxiBody()], [playerBody], { drawDist: 1e4, lodScale: 100, solid: true });
    playerWheels = [0, 1, 2, 3].map(() => instance(car.x, 0, car.z, car.h, 1, [1, 1, 1, 0], 0.4, 0.6));
    batch([Vehicles.wheel(Vehicles.SPECS.sedan.wheelR)], playerWheels, { drawDist: 1e4, lodScale: 100, solid: true });
  }

  // ------------------------------------------------------- per-frame updates
  const tmpBase = new Float32Array(16), tmpLocal = new Float32Array(16);

  function syncInstances() {
    affine(playerBody.data, 0, car.x, car.y, car.z, car.h, car.pitch, car.roll, 1, 1, 1);
    playerBody.data.set([1, 1, 1, car.braking ? 1 : 0], 12);
    playerBody.x = car.x;
    playerBody.y = car.y;
    playerBody.z = car.z;
    affine(tmpBase, 0, car.x, car.y, car.z, car.h, 0, 0, 1, 1, 1);
    const spec = Vehicles.SPECS.sedan;
    Vehicles.wheelSpots(spec).forEach(([x, z], k) => {
      const inst = playerWheels[k];
      affine(tmpLocal, 0, x, spec.wheelR, z, k < 2 ? -car.steer * 0.45 : 0, car.spin, 0, 1, 1, 1);
      affineMul(inst.data, 0, tmpBase, 0, tmpLocal, 0);
      inst.x = car.x;
      inst.y = car.y;
      inst.z = car.z;
    });
    for (const inst of vehicleInstances) {
      const c = inst.car;
      affine(inst.data, 0, c.x, 0, c.z, c.h, 0, 0, 1, 1, 1);
      inst.data[15] = c.tint[3];
      inst.x = c.x;
      inst.z = c.z;
    }
    for (const inst of peopleInstances) {
      const p = inst.person;
      affine(inst.data, 0, p.x, p.y, p.z, p.h, 0, 0, 1, 1, 1);
      inst.data[15] = p.phase;
      inst.x = p.x;
      inst.y = p.y;
      inst.z = p.z;
    }
    for (const head of lamps) {
      const s = Vehicles.signalState(head.i, head.j, head.axis, simTime);
      if (s === head.state) continue;
      head.state = s;
      const lit = { r: 0, y: 1, g: 2 }[s];
      head.lenses.forEach((lens, k) => {
        const dim = k === lit ? 1 : 0.16;
        lens.inst.data.set([lens.tint[0] * dim, lens.tint[1] * dim, lens.tint[2] * dim, k === lit ? 1 : 0], 12);
      });
    }
  }

  // ----------------------------------------------------------------- physics
  const GRID = 16;
  const grid = new Map();
  let buildings = [];

  function indexColliders(list) {
    for (const c of list) {
      const hw = c.r || c.hw, hd = c.r || c.hd;
      for (let gx = Math.floor((c.x - hw - 2) / GRID); gx <= Math.floor((c.x + hw + 2) / GRID); gx++) {
        for (let gz = Math.floor((c.z - hd - 2) / GRID); gz <= Math.floor((c.z + hd + 2) / GRID); gz++) {
          const key = gx * 10000 + gz;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(c);
        }
      }
    }
    buildings = list.filter(c => c.hw > 1.6 && c.hd > 1.6);
  }
  const nearby = (x, z) => grid.get(Math.floor(x / GRID) * 10000 + Math.floor(z / GRID)) || [];
  const insideBuilding = (x, z) => buildings.some(c => Math.abs(x - c.x) < c.hw + 0.3 && Math.abs(z - c.z) < c.hd + 0.3);

  const RADIUS = 1.02;
  const CIRCLES = [1.45, 0, -1.45];

  // Push the car out along (nx, nz); returns the impact speed.
  function respond(nx, nz, push, offset, ovx, ovz) {
    car.x += nx * push;
    car.z += nz * push;
    // Off-centre hits also turn the car a little.
    car.h = wrapAngle(car.h - offset * (nx * -Math.cos(car.h) + nz * Math.sin(car.h)) * push * 0.12);
    const vn = (car.vx - ovx) * nx + (car.vz - ovz) * nz;
    if (vn >= 0) return 0;
    car.vx -= nx * vn * 1.22;
    car.vz -= nz * vn * 1.22;
    const scrub = 1 - Math.min(0.3, -vn * 0.014);
    car.vx *= scrub;
    car.vz *= scrub;
    return -vn;
  }

  function collide() {
    let impact = 0;
    for (const off of CIRCLES) {
      const fx = Math.sin(car.h), fz = Math.cos(car.h);
      const px = car.x + fx * off, pz = car.z + fz * off;
      for (const c of nearby(px, pz)) {
        let nx, nz, push;
        if (c.r !== undefined) {
          const dx = px - c.x, dz = pz - c.z, d = Math.hypot(dx, dz), min = c.r + RADIUS;
          if (d >= min) continue;
          nx = d > 1e-4 ? dx / d : 1;
          nz = d > 1e-4 ? dz / d : 0;
          push = min - d;
        } else {
          const dx = px - clamp(px, c.x - c.hw, c.x + c.hw), dz = pz - clamp(pz, c.z - c.hd, c.z + c.hd);
          const d = Math.hypot(dx, dz);
          if (d >= RADIUS) continue;
          if (d > 1e-4) {
            nx = dx / d;
            nz = dz / d;
            push = RADIUS - d;
          } else {
            const ox = c.hw - Math.abs(px - c.x), oz = c.hd - Math.abs(pz - c.z);
            nx = ox < oz ? Math.sign(px - c.x) || 1 : 0;
            nz = ox < oz ? 0 : Math.sign(pz - c.z) || 1;
            push = Math.min(ox, oz) + RADIUS;
          }
        }
        impact = Math.max(impact, respond(nx, nz, push, off, 0, 0));
      }
    }
    for (const t of traffic.cars) {
      if (Math.abs(t.x - car.x) > 10 || Math.abs(t.z - car.z) > 10) continue;
      const bus = t.type === 'bus';
      const offsets = bus ? [-3.9, -1.95, 0, 1.95, 3.9] : CIRCLES;
      const tr = bus ? 1.25 : RADIUS;
      const tfx = Math.sin(t.h), tfz = Math.cos(t.h);
      for (const off of CIRCLES) {
        for (const o of offsets) {
          const dx = car.x + Math.sin(car.h) * off - (t.x + tfx * o);
          const dz = car.z + Math.cos(car.h) * off - (t.z + tfz * o);
          const d = Math.hypot(dx, dz), min = RADIUS + tr;
          if (d >= min || d < 1e-4) continue;
          const hit = respond(dx / d, dz / d, (min - d) * 0.8, off, tfx * t.v, tfz * t.v);
          if (hit > 1) t.v *= 0.6;
          impact = Math.max(impact, hit);
        }
      }
    }
    const xMax = World.X1 + 72;
    if (car.x > xMax || car.x < -620) {
      car.x = clamp(car.x, -620, xMax);
      car.vx *= -0.2;
    }
    if (Math.abs(car.z) > 640) {
      car.z = clamp(car.z, -640, 640);
      car.vz *= -0.2;
    }
    return impact;
  }

  function physics(dt) {
    const up = keys.KeyW || keys.ArrowUp, down = keys.KeyS || keys.ArrowDown;
    const left = keys.KeyA || keys.ArrowLeft, right = keys.KeyD || keys.ArrowRight;
    const hand = !!keys.Space;
    const fx = Math.sin(car.h), fz = Math.cos(car.h);
    // Driver's right-hand side is (-cos h, sin h).
    let fs = car.vx * fx + car.vz * fz;
    const lat = car.vx * -fz + car.vz * fx;

    car.boosting = !!((keys.ShiftLeft || keys.ShiftRight) && up && car.boost > 0.02);
    car.boost = clamp(car.boost + (car.boosting ? -dt / 3.5 : dt / 14), 0, 1);
    const vmax = (car.boosting ? 56 : 44) * (0.78 + 0.22 * car.health);
    car.braking = false;
    car.throttle = 0;
    if (up) {
      if (fs < -0.5) {
        fs = Math.min(0, fs + 30 * dt);
        car.braking = true;
      } else {
        fs += (car.boosting ? 18 : 11) * Math.max(0, 1 - (fs / vmax) ** 2) * dt;
        car.throttle = 1;
      }
    }
    if (down) {
      if (fs > 0.5) {
        fs = Math.max(0, fs - 32 * dt);
        car.braking = true;
      } else {
        fs = Math.max(-11, fs - 8 * dt);
        car.throttle = -1;
      }
    }
    const resistance = (up || down ? 0.4 : 2.4) + 0.0011 * fs * fs + (hand ? 7 : 0);
    fs -= Math.sign(fs) * Math.min(Math.abs(fs), resistance * dt);

    const input = (right ? 1 : 0) - (left ? 1 : 0);
    car.steer += (input - car.steer) * damp(input ? 6 : 11, dt);
    const speed = Math.abs(fs);
    const rate = 2.3 / (1 + speed * 0.033) * Math.min(1, speed / 5) * Math.sign(fs || 1) * (hand ? 1.55 : 1);
    car.yawRate += (car.steer * rate - car.yawRate) * damp(hand ? 5 : 10, dt);

    // Keep the world velocity, turn the body, then let the tyres grip.
    const vx = fx * fs - fz * lat, vz = fz * fs + fx * lat;
    car.h = wrapAngle(car.h - car.yawRate * dt);
    const nfx = Math.sin(car.h), nfz = Math.cos(car.h);
    let f = vx * nfx + vz * nfz, l = vx * -nfz + vz * nfx;
    const keep = Math.exp(-(hand ? 1.5 : 7.5) * dt);
    f += Math.sign(f) * Math.abs(l) * (1 - keep) * 0.55;
    l *= keep;
    car.vx = nfx * f - nfz * l;
    car.vz = nfz * f + nfx * l;
    car.x += car.vx * dt;
    car.z += car.vz * dt;

    const impact = collide();
    car.speed = car.vx * Math.sin(car.h) + car.vz * Math.cos(car.h);
    car.slip = l;
    if (impact > 5) {
      Sound.crash(impact);
      car.health = Math.max(0, car.health - (impact - 5) * 0.016);
      cam.shake = Math.max(cam.shake, Math.min(0.45, impact * 0.018));
    }
    car.health = Math.min(1, car.health + dt * 0.012);

    // Sit on the ground, with a little body roll and pitch.
    const hf = World.groundHeight(car.x + nfx * 1.45, car.z + nfz * 1.45);
    const hb = World.groundHeight(car.x - nfx * 1.45, car.z - nfz * 1.45);
    const hl = World.groundHeight(car.x + nfz * 0.82, car.z - nfx * 0.82);
    const hr = World.groundHeight(car.x - nfz * 0.82, car.z + nfx * 0.82);
    car.y += ((hf + hb + hl + hr) / 4 - car.y) * damp(20, dt);
    const accel = (car.speed - car.lastSpeed) / dt;
    car.lastSpeed = car.speed;
    const pitch = clamp(-accel * 0.0022, -0.04, 0.04) + Math.atan2(hb - hf, 2.9);
    const roll = clamp(-0.0026 * car.speed * car.yawRate, -0.06, 0.06) + Math.atan2(hl - hr, 1.64);
    car.pitch += (pitch - car.pitch) * damp(9, dt);
    car.roll += (roll - car.roll) * damp(9, dt);
    car.spin = (car.spin + car.speed * dt / Vehicles.SPECS.sedan.wheelR) % TAU;

    // Drifting pays.
    if (Math.abs(car.slip) > 4 && speed > 8) {
      car.drift = Math.min(1, car.drift + dt * Math.abs(car.slip) * 0.045);
      car.driftIdle = 0;
    } else if (car.drift > 0) {
      car.driftIdle += dt;
      if (car.driftIdle > 0.8) {
        if (car.drift > 0.12) {
          const bonus = Math.round(car.drift * 60) * 10;
          earn(bonus);
          Hud.banner('DRIFT BONUS', '+' + Hud.fmtCash(bonus) + ' · انزلاق', 1.6);
        }
        car.drift = 0;
      }
    }
  }

  function resetCar() {
    const { roadsX, roadsZ, X0, X1, Z0, Z1 } = World;
    let target = null;
    for (const r of roadsX) {
      const d = Math.abs(car.x - r.c) + Math.max(0, Z0 - car.z, car.z - Z1);
      if (!target || d < target.d) target = { d, r, vertical: true };
    }
    for (const r of roadsZ) {
      const d = Math.abs(car.z - r.c) + Math.max(0, X0 - car.x, car.x - X1);
      if (d < target.d) target = { d, r, vertical: false };
    }
    const { r, vertical } = target;
    if (vertical) {
      car.h = Math.cos(car.h) >= 0 ? 0 : Math.PI;
      car.x = r.c - Math.cos(car.h) * r.lanes[0];
      car.z = clamp(car.z, Z0 + 10, Z1 - 10);
    } else {
      car.h = Math.sin(car.h) >= 0 ? Math.PI / 2 : -Math.PI / 2;
      car.z = r.c + Math.sin(car.h) * r.lanes[0];
      car.x = clamp(car.x, X0 + 10, X1 - 10);
    }
    car.vx = car.vz = car.yawRate = car.steer = car.speed = car.lastSpeed = 0;
    cam.yaw = car.h;
  }

  // ------------------------------------------------------------------ modes
  function earn(amount) {
    cash += amount;
    store.set('sahra-cash', Math.round(cash));
  }

  function restartTrial() {
    Object.assign(car, { x: SPAWN.x, y: 0, z: SPAWN.z, h: SPAWN.h, vx: 0, vz: 0, speed: 0, lastSpeed: 0, yawRate: 0, steer: 0,
      health: 1, boost: 1, drift: 0 });
    cam.yaw = car.h;
    cam.yawOffset = cam.pitchOffset = 0;
    cpIndex = 0;
    lapStart = simTime;
    pathTimer = 0;
    // Clear the cars sitting on the start line.
    for (const t of traffic.cars) {
      if (Math.hypot(t.x - car.x, t.z - car.z) < 16) traffic.respawn(t, car.x, car.z, 0, 1);
    }
  }

  function setMode(trial) {
    timeTrial = trial;
    $('btn-mode').textContent = 'Mode: ' + (trial ? 'Time trial · حلقة الزمن' : 'Free roam · جولة حرة');
    $('race').classList.toggle('free', !trial);
    pathTimer = 0;
    path = null;
    if (trial) {
      restartTrial();
      Hud.banner('TIME TRIAL', 'Follow the yellow route · اتبع المسار', 2.4);
    } else {
      Hud.banner('FREE ROAM', 'جولة حرة', 2);
    }
  }

  function updateMode(dt) {
    if (!timeTrial) {
      scene.markers.length = 0;
      return;
    }
    lapTime = simTime - lapStart;
    let cp = checkpoints[cpIndex];
    if (Math.hypot(car.x - cp.x, car.z - cp.z) < 9.5) {
      cpIndex++;
      pathTimer = 0;
      if (cpIndex >= checkpoints.length) {
        laps++;
        const record = best === null || lapTime < best;
        if (record) {
          best = lapTime;
          store.set('sahra-best-gta', best);
        }
        const reward = 2500 + (record ? 1000 : 0);
        earn(reward);
        Hud.banner(record ? 'NEW BEST LAP' : 'LAP COMPLETE', `${Hud.fmtTime(lapTime)}  ·  +${Hud.fmtCash(reward)}`, 3);
        Sound.chime([523, 659, 784, 1047]);
        cpIndex = 0;
        lapStart = simTime;
      } else {
        earn(300);
        Hud.banner('CHECKPOINT', `${cpIndex}/${checkpoints.length}  ·  +$300`, 1.6);
        Sound.chime([784, 1047]);
      }
      cp = checkpoints[cpIndex];
    }
    const next = checkpoints[(cpIndex + 1) % checkpoints.length];
    scene.markers.length = 0;
    scene.markers.push({ x: cp.x, y: 0, z: cp.z, r: 4.5, h: 3.2, color: [1.0, 0.72, 0.08] });
    scene.markers.push({ x: next.x, y: 0, z: next.z, r: 2.2, h: 1.4, color: [0.25, 0.55, 1.0] });
    pathTimer -= dt;
    if (pathTimer <= 0) {
      pathTimer = 0.4;
      path = Hud.route(car, cp);
    } else if (path) {
      path[0] = [car.x, car.z];
    }
  }

  // ----------------------------------------------------------------- camera
  const CAMERAS = [
    { dist: 7.1, height: 2.45, ahead: 3.0, look: 1.42, fov: 0.86 },
    { dist: 10.4, height: 3.5, ahead: 3.0, look: 1.5, fov: 0.86 },
    { hood: true, fov: 1.02 },
    { dist: 17, height: 24, ahead: 6, look: 0, fov: 0.86 },
  ];
  const cam = { mode: 0, yaw: 0, yawOffset: 0, pitchOffset: 0, idle: 9, eye: [0, 3, 0], target: [0, 1, 0], fov: 0.86, shake: 0, blend: 0, from: null };

  function updateCamera(dt) {
    const v = Math.hypot(car.vx, car.vz);
    const c = CAMERAS[cam.mode];
    let want = car.h;
    if (v > 5 && car.speed > 0) want = car.h + wrapAngle(Math.atan2(car.vx, car.vz) - car.h) * 0.4;
    cam.yaw = wrapAngle(cam.yaw + wrapAngle(want - cam.yaw) * damp(c.hood ? 40 : 4.5, dt));
    cam.idle += dt;
    if (cam.idle > 1.6) {
      cam.yawOffset *= 1 - damp(2.5, dt);
      cam.pitchOffset *= 1 - damp(2.5, dt);
    }
    const back = keys.KeyB;
    const yaw = cam.yaw + cam.yawOffset + (back ? Math.PI : 0);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let eye, target;
    if (c.hood) {
      const hx = Math.sin(car.h), hz = Math.cos(car.h), o = back ? -1.9 : 0.66;
      eye = [car.x + hx * o, car.y + 1.53, car.z + hz * o];
      target = [eye[0] + fx * 10, eye[1] - 0.75 - cam.pitchOffset * 7, eye[2] + fz * 10];
    } else {
      const dist = c.dist + Math.min(v, 50) * 0.028;
      const cp = Math.cos(cam.pitchOffset), sp = Math.sin(cam.pitchOffset);
      eye = [car.x - fx * dist * cp, car.y + c.height + dist * sp, car.z - fz * dist * cp];
      target = [car.x + fx * c.ahead, car.y + c.look, car.z + fz * c.ahead];
      // Pull in if a building is between the car and the camera.
      if (eye[1] < 14) {
        for (let t = 0.3; t <= 1.001; t += 0.1) {
          if (insideBuilding(lerp(car.x, eye[0], t), lerp(car.z, eye[2], t))) {
            const k = Math.max(0.25, t - 0.12);
            eye = [lerp(car.x, eye[0], k), eye[1], lerp(car.z, eye[2], k)];
            break;
          }
        }
      }
    }
    eye[1] = Math.max(eye[1], World.groundHeight(eye[0], eye[2]) + 0.6);
    let fov = c.fov + Math.min(v, 56) * 0.0036;
    if (cam.blend > 0) {
      cam.blend = Math.max(0, cam.blend - dt / 1.4);
      const k = cam.blend * cam.blend * (3 - 2 * cam.blend);
      eye = eye.map((e, i) => lerp(e, cam.from.eye[i], k));
      target = target.map((e, i) => lerp(e, cam.from.target[i], k));
      fov = lerp(fov, cam.from.fov, k);
    }
    if (cam.shake > 0.002) {
      eye = eye.map(e => e + (Math.random() - 0.5) * cam.shake);
      cam.shake *= Math.exp(-7 * dt);
    }
    cam.eye = eye;
    cam.target = target;
    cam.fov += (fov - cam.fov) * (cam.blend > 0 ? 1 : damp(4, dt));
  }

  // The title screen looks up the boulevard.
  function introCamera(time) {
    cam.eye = [car.x + 1.7 + Math.sin(time * 0.13) * 0.5, 2.3 + Math.sin(time * 0.21) * 0.25, car.z - 7.4];
    cam.target = [car.x + 6, 2.7, car.z + 20];
    cam.fov = 0.9;
  }

  // -------------------------------------------------------------------- HUD
  function updateHud(dt) {
    Hud.set('cash', Hud.fmtCash(cash));
    Hud.set('kmh', String(Math.round(Math.abs(car.speed) * 3.6)));
    Hud.set('cp', timeTrial ? `${cpIndex}/${checkpoints.length}` : '—');
    Hud.set('time', timeTrial ? Hud.fmtTime(lapTime) : '--:--.-');
    Hud.set('best', best === null ? '—' : Hud.fmtTime(best));
    Hud.set('laps', String(laps));
    Hud.bar('health-bar', car.health);
    Hud.bar('boost-bar', car.boost);
    Hud.bar('drift-bar', car.drift);
    Hud.street(car, dt);
    const blips = [];
    if (timeTrial) {
      const n = checkpoints[(cpIndex + 1) % checkpoints.length];
      blips.push({ x: n.x, z: n.z, r: 6, color: '#4a90ff' });
    }
    Hud.drawMap({
      car, camYaw: cam.yaw + cam.yawOffset + (keys.KeyB ? Math.PI : 0), speed: Math.abs(car.speed),
      target: timeTrial ? checkpoints[cpIndex] : null, path: timeTrial ? path : null, blips,
    });
  }

  let helpTimer = 0;
  function showHelp(seconds) {
    helpTimer = seconds;
    $('help').classList.add('show');
  }

  // ------------------------------------------------------------------- menu
  function startGame() {
    if (state !== 'start') return;
    Sound.init();
    cam.from = { eye: cam.eye.slice(), target: cam.target.slice(), fov: cam.fov };
    cam.blend = 1;
    state = 'playing';
    $('start').classList.add('hidden');
    document.body.classList.add('playing');
    setMode(true);
    showHelp(9);
    canvas.focus();
  }

  function setPaused(p) {
    if (state !== 'playing' && state !== 'paused') return;
    state = p ? 'paused' : 'playing';
    $('menu').classList.toggle('hidden', !p);
    for (const k in keys) keys[k] = false;
  }

  function toggleMute() {
    muted = !muted;
    Sound.setMuted(muted);
    $('btn-mute').textContent = 'Sound: ' + (muted ? 'off · مغلق' : 'on · يعمل');
  }

  function cycleQuality() {
    quality = { high: 'medium', medium: 'low', low: 'high' }[quality] || 'high';
    store.set('sahra-quality', quality);
    renderer.autoScale = 1;
    renderer.setQuality(quality);
    $('btn-quality').textContent = 'Graphics: ' + quality;
  }

  function bindUi() {
    $('btn-start').onclick = startGame;
    $('btn-resume').onclick = () => setPaused(false);
    $('btn-restart').onclick = () => {
      setPaused(false);
      setMode(true);
    };
    $('btn-mode').onclick = () => {
      setPaused(false);
      setMode(!timeTrial);
    };
    $('btn-mute').onclick = toggleMute;
    $('btn-quality').onclick = cycleQuality;
    $('btn-quality').textContent = 'Graphics: ' + quality;
    // Keep Space and Enter from re-pressing a button that was clicked.
    document.querySelectorAll('button').forEach(b => b.addEventListener('click', () => b.blur()));

    addEventListener('keydown', e => {
      if (e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      if (state === 'start') {
        if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) startGame();
        return;
      }
      if (state === 'loading') return;
      if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
        setPaused(state === 'playing');
        return;
      }
      if (state !== 'playing') return;
      Sound.init();
      keys[e.code] = true;
      if (e.repeat) return;
      if (e.code === 'KeyC' || e.code === 'KeyV') cam.mode = (cam.mode + 1) % CAMERAS.length;
      else if (e.code === 'KeyR') resetCar();
      else if (e.code === 'KeyT') setMode(!timeTrial);
      else if (e.code === 'KeyM') toggleMute();
      else if (e.code === 'KeyH') showHelp(helpTimer > 0 ? 0 : 12);
    });
    addEventListener('keyup', e => {
      keys[e.code] = false;
    });
    addEventListener('blur', () => {
      for (const k in keys) keys[k] = false;
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state === 'playing') setPaused(true);
    });

    // Drag to look around, like a mouse-controlled GTA camera.
    let drag = null;
    canvas.addEventListener('pointerdown', e => {
      drag = [e.clientX, e.clientY];
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      cam.yawOffset = wrapAngle(cam.yawOffset - (e.clientX - drag[0]) * 0.006);
      cam.pitchOffset = clamp(cam.pitchOffset + (e.clientY - drag[1]) * 0.004, -0.14, 0.75);
      cam.idle = 0;
      drag = [e.clientX, e.clientY];
    });
    const release = () => {
      drag = null;
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
  }

  // ------------------------------------------------------------------- loop
  let last = 0, frameEma = 16, adaptTimer = 0;

  // Lower the render resolution if the machine cannot keep up.
  function adapt(ms, dt) {
    frameEma += (ms - frameEma) * 0.05;
    adaptTimer += dt;
    if (adaptTimer < 2) return;
    adaptTimer = 0;
    if (frameEma > 27) renderer.autoScale = Math.max(0.55, renderer.autoScale - 0.12);
    else if (frameEma < 18) renderer.autoScale = Math.min(1, renderer.autoScale + 0.06);
  }

  function simulate(dt) {
    simTime += dt;
    if (state === 'playing') {
      const steps = Math.ceil(dt / (1 / 90));
      for (let i = 0; i < steps; i++) physics(dt / steps);
    }
    traffic.update(dt, simTime, car);
    crowd.update(dt, car, Math.abs(car.speed));
    if (state === 'playing') updateMode(dt);
  }

  function frame(now) {
    const ms = Math.min(now - last, 100);
    const dt = clamp(ms / 1000, 0.001, 0.05);
    last = now;
    if (state !== 'paused') simulate(dt);
    syncInstances();
    if (state === 'start') introCamera(now / 1000);
    else if (state === 'playing') updateCamera(dt);

    const blur = state === 'playing' ? clamp((Math.abs(car.speed) - 26) / 26, 0, 1) * (car.boosting ? 1 : 0.55) : 0;
    const focus = state !== 'start' && !CAMERAS[cam.mode].hood ? [car.x, car.y + 0.8, car.z] : null;
    renderer.render(scene, { eye: cam.eye, target: cam.target, fov: cam.fov, focus }, { time: simTime, blur, dim: state === 'paused' ? 0.35 : 1 });

    if (state !== 'start') {
      updateHud(dt);
      if (helpTimer > 0 && state === 'playing') {
        helpTimer -= dt;
        if (helpTimer <= 0) $('help').classList.remove('show');
      } else if (helpTimer <= 0) $('help').classList.remove('show');
    }
    Sound.update(car.speed, car.throttle, car.slip, car.boosting, state !== 'playing', !!keys.KeyE);
    adapt(ms, dt);
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------- boot
  const paint = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  function progress(p, label) {
    $('load-bar').style.width = Math.round(p * 100) + '%';
    if (label) $('load-label').textContent = label;
  }

  async function boot() {
    try {
      renderer = new Renderer(canvas);
    } catch (e) {
      console.error(e);
      $('nogl').classList.remove('hidden');
      $('start').classList.add('hidden');
      return;
    }
    try {
      progress(0.02, 'Loading textures · تحميل الصور');
      await renderer.loadTextures(p => progress(0.05 + p * 0.45));
      progress(0.55, 'Building the city · بناء المدينة');
      await paint();
      built = World.build();
      indexColliders(built.colliders);
      Hud.init(World, built);
      progress(0.7);
      await paint();
      buildChunks();
      buildTrees();
      progress(0.85, 'Planting palms · زراعة النخيل');
      await paint();
      buildProps();
      buildParked();
      buildTraffic();
      buildPeople();
      buildPlayer();
      checkpoints = [[4, 3], [2, 3], [2, 7], [6, 7], [6, 4], [9, 4], [9, 1], [4, 1]]
        .map(([i, j]) => ({ x: World.roadsX[i].c, z: World.roadsZ[j].c }));
      renderer.setQuality(quality);
      bindUi();
      progress(1, 'Ready · جاهز');
      $('loading').classList.add('hidden');
      $('btn-start').disabled = false;
      state = 'start';
      cam.yaw = car.h;
      last = performance.now();
      requestAnimationFrame(frame);
    } catch (e) {
      console.error(e);
      $('load-label').textContent = 'Failed to start: ' + e.message;
    }
  }

  // Handles for debugging and automated screenshots.
  window.GAME = {
    car, cam, scene, keys, startGame, setPaused,
    get state() { return state; },
    get renderer() { return renderer; },
    get traffic() { return traffic; },
    // Advance the simulation without drawing.
    step(seconds) {
      for (let t = 0; t < seconds - 1e-6; t += 1 / 60) {
        simulate(1 / 60);
        if (state === 'playing') updateCamera(1 / 60);
      }
      return { x: car.x, z: car.z, h: car.h, speed: car.speed, health: car.health, cp: cpIndex, laps, cash, simTime };
    },
  };

  boot();
})();
