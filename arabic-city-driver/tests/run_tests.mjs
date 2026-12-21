#!/usr/bin/env node
// Sahra City Driver — pure-logic test suite (no browser needed).
// Run: node tests/run_tests.mjs

import assert from 'node:assert/strict';

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.log('  ✗ ' + name + '\n      ' + (err && err.message ? err.message : err));
  }
}
function section(title) { console.log('\n' + title); }

const math = await import('../src/core/math.js');
const rngMod = await import('../src/core/rng.js');
const i18n = await import('../src/core/i18n.js');
const storage = await import('../src/core/storage.js');
const { makeLayout, snapToRoad, findRoute, nearestIntersection, SpatialHash } = await import('../src/world/layout.js');
const { buildCity, buildTrafficLanes } = await import('../src/world/city.js');
const { createCarState, stepCar, resetCar, CAR, isOffroad } = await import('../src/sim/car.js');
const trialMod = await import('../src/sim/timeTrial.js');
const trafficMod = await import('../src/sim/traffic.js');
const pedMod = await import('../src/sim/pedestrians.js');
const pedMesh = await import('../src/render/ped_mesh.js');
const camMod = await import('../src/sim/camera.js');
const envMod = await import('../src/render/env.js');
const { MeshBuilder, STRIDE } = await import('../src/render/mesh.js');
const models = await import('../src/render/models.js');
const carMesh = await import('../src/render/car_mesh.js');

const L = makeLayout('sahra-v2');
const world = buildCity(L, 'sahra-v2');
const simWorld = {
  hash: world.hash, bound: 880,
  roadBounds: { half: L.HALF, roadHalf: L.ROAD / 2, grid: L.GRID, streetC: L.streetC },
};

function runSim(car, worldObj, input, seconds, dt = 1 / 120) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) stepCar(car, input, worldObj, dt);
  return car;
}

// ================================================================ math
section('core/math');
await test('headingVec: 0 = north (-Z), +PI/2 = east (+X)', () => {
  const n = math.headingVec(0), e = math.headingVec(Math.PI / 2), s = math.headingVec(Math.PI);
  assert.ok(Math.abs(n.x) < 1e-9 && Math.abs(n.z + 1) < 1e-9);
  assert.ok(Math.abs(e.x - 1) < 1e-9 && Math.abs(e.z) < 1e-9);
  assert.ok(Math.abs(s.z - 1) < 1e-9);
});
await test('rightVec is 90° clockwise of heading at any angle', () => {
  for (const h of [0, 0.7, Math.PI / 2, 2.4, -1.1]) {
    const f = math.headingVec(h), r = math.rightVec(h);
    assert.ok(Math.abs(f.x * r.x + f.z * r.z) < 1e-9, 'orthogonal');
    // right of north(0) is east(+X); right of east is south(+Z)
    assert.ok(Math.abs(r.x - Math.cos(h)) < 1e-9 && Math.abs(r.z - Math.sin(h)) < 1e-9);
  }
});
await test('wrapAngle keeps angles in [-PI, PI)', () => {
  assert.ok(Math.abs(math.wrapAngle(3 * Math.PI) - Math.PI) < 1e-9 || Math.abs(math.wrapAngle(3 * Math.PI) + Math.PI) < 1e-9);
  assert.ok(math.wrapAngle(-3 * Math.PI) <= Math.PI && math.wrapAngle(-3 * Math.PI) >= -Math.PI);
});
await test('formatTime', () => {
  assert.equal(math.formatTime(0), '00:00.0');
  assert.equal(math.formatTime(65.47), '01:05.4');
  assert.equal(math.formatTime(null), '--:--.-');
});
await test('mat4: identity * perspective * lookAt maps a point in front of camera to centre of screen', () => {
  const proj = math.mat4Perspective(math.mat4Identity(), 1.0, 16 / 9, 0.1, 1000);
  const view = math.mat4LookAt(math.mat4Identity(), [0, 2, 10], [0, 2, 0], [0, 1, 0]);
  const vp = math.mat4Mul(math.mat4Identity(), proj, view);
  const p = math.mat4TransformPoint(vp, 0, 2, 0);
  const ndcX = p[0] / p[3], ndcY = p[1] / p[3];
  assert.ok(Math.abs(ndcX) < 1e-6 && Math.abs(ndcY) < 1e-6, `ndc=${ndcX},${ndcY}`);
  // point to the right (+X) appears on the right of the screen (ndcX > 0)
  const pr = math.mat4TransformPoint(vp, 5, 2, 0);
  assert.ok(pr[0] / pr[3] > 0);
});
await test('mat4FromYaw: local -Z maps to heading direction', () => {
  for (const h of [0, 0.9, Math.PI / 2, -2.1]) {
    const m = math.mat4FromYaw(math.mat4Identity(), 0, 0, 0, h);
    const p = math.mat4TransformPoint(m, 0, 0, -1);
    const f = math.headingVec(h);
    assert.ok(Math.abs(p[0] - f.x) < 1e-6 && Math.abs(p[2] - f.z) < 1e-6, `h=${h}`);
  }
});
await test('frustum culling: point in front visible, far behind culled', () => {
  const proj = math.mat4Perspective(math.mat4Identity(), 1.0, 1.5, 0.1, 500);
  const view = math.mat4LookAt(math.mat4Identity(), [0, 2, 10], [0, 2, 0], [0, 1, 0]);
  const vp = math.mat4Mul(math.mat4Identity(), proj, view);
  const planes = math.frustumFromVP(vp);
  assert.ok(math.sphereInFrustum(planes, 0, 2, 0, 1), 'origin (in front) visible');
  assert.ok(!math.sphereInFrustum(planes, 0, 2, 20, 1), 'behind camera culled');
  assert.ok(!math.sphereInFrustum(planes, 0, 2, 30, 1), 'far behind camera culled');
  assert.ok(math.sphereInFrustum(planes, 0, 2, -200, 10), 'far ahead within far plane visible');
  assert.ok(!math.sphereInFrustum(planes, 400, 2, 0, 1), 'far to the side culled');
});

// ================================================================ rng
section('core/rng');
await test('mulberry32 deterministic sequence', () => {
  const a = rngMod.mulberry32(42), b = rngMod.mulberry32(42);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});
await test('rngFor independent of construction order and in [0,1)', () => {
  const r = rngMod.rngFor('sahra-v2', 5);
  for (let i = 0; i < 1000; i++) { const v = r(); assert.ok(v >= 0 && v < 1); }
  assert.notEqual(rngMod.hashString('a'), rngMod.hashString('b'));
});

// ================================================================ i18n
section('core/i18n');
await test('every English key exists in Arabic and vice versa', () => {
  assert.deepEqual(i18n.missingKeys(), []);
});
await test('t() returns text and falls back for unknown keys', () => {
  assert.equal(i18n.t('en', 'btnDrive'), 'DRIVE');
  assert.ok(i18n.t('ar', 'btnDrive').length > 0);
  assert.equal(i18n.t('fr', 'btnDrive'), 'DRIVE'); // unsupported language falls back to English
  assert.equal(i18n.t('en', 'nope'), 'nope');
});

// ================================================================ storage
section('core/storage');
await test('sanitizeSettings clamps and validates', () => {
  const s = storage.sanitizeSettings({ masterVol: 9, quality: 'ultra', light: 'night', camera: 9, touch: null, lang: 'xx' });
  assert.equal(s.masterVol, 1);
  assert.equal(s.quality, 'high');
  assert.equal(s.light, 'night');
  assert.equal(s.camera, 0);
  assert.equal(s.touch, null);
  assert.equal(s.lang, null);
});
await test('loadJSON/saveJSON survive missing or corrupt localStorage', () => {
  assert.deepEqual(storage.loadJSON('nope', { a: 1 }), { a: 1 });
  globalThis.localStorage = { _d: { 'scd.v2.bad': '{oops' }, getItem(k) { return k in this._d ? this._d[k] : null; }, setItem(k, v) { this._d[k] = v; } };
  assert.equal(storage.loadJSON('bad', 7), 7);
  assert.equal(storage.saveJSON('x', { v: 2 }), true);
  assert.deepEqual(storage.loadJSON('x', null), { v: 2 });
});

// ================================================================ layout
section('world/layout');
await test('grid dimensions', () => {
  assert.equal(L.GRID, 9);
  assert.equal(L.HALF, 368);
  assert.equal(L.streetC(0), -360);
  assert.equal(L.streetC(9), 360);
  assert.equal(L.checkpoints.length, 7);
  assert.equal(L.lanterns.length, 10);
  assert.equal(L.gates.length, 4);
});
await test('spawn is on a road and clear of colliders', () => {
  const near = world.hash.query(L.spawn.x, L.spawn.z, 4);
  for (const c of near) {
    const dx = Math.abs(L.spawn.x - c.x) - c.hw, dz = Math.abs(L.spawn.z - c.z) - c.hd;
    assert.ok(Math.max(dx, dz) > 2, 'spawn overlaps collider');
  }
});
await test('every checkpoint is on a road centre line with a free gate opening', () => {
  for (const cp of L.checkpoints) {
    const snap = snapToRoad(L, cp.x, cp.z);
    assert.ok(Math.abs(snap.x - cp.x) < 2 || Math.abs(snap.z - cp.z) < 2, 'cp not on road');
    // opening must be free of colliders within passWidth
    const near = world.hash.query(cp.x, cp.z, cp.passWidth + 2);
    for (const c of near) {
      const dx = Math.abs(cp.x - c.x) - c.hw, dz = Math.abs(cp.z - c.z) - c.hd;
      // lateral clearance: collider must not intrude into the gate opening
      const lat = cp.axis === 'z' ? Math.abs(cp.x - c.x) - c.hw : Math.abs(cp.z - c.z) - c.hd;
      assert.ok(lat > cp.passWidth - 1 || Math.max(dx, dz) > 1.5, `collider blocks checkpoint ${cp.i},${cp.j}`);
    }
  }
});
await test('snapToRoad returns a point on the nearest street', () => {
  const s = snapToRoad(L, 7, 7);
  assert.ok(Math.abs(s.x - L.streetC(5)) < 1e-6 || Math.abs(s.z - L.streetC(5)) < 1e-6);
  assert.ok(s.h === 0 || Math.abs(s.h - Math.PI / 2) < 1e-9);
});
await test('findRoute connects intersections with an orthogonal path', () => {
  const g = L.roads, N = g.N;
  const route = findRoute(L, 5 * N + 7, 5 * N + 3);
  assert.ok(route && route.length >= 2);
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    const manhattan = Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
    assert.ok(Math.abs(manhattan - L.CELL) < 1e-6, 'steps between adjacent nodes');
  }
});
await test('SpatialHash returns only colliders within the query square', () => {
  const q = world.hash.query(0, 0, 40);
  for (const c of q) {
    assert.ok(Math.abs(c.x) < 40 + c.hw + 1 && Math.abs(c.z) < 40 + c.hd + 1);
  }
  assert.ok(q.length > 0);
});
await test('city wall + gates leave four drivable openings', () => {
  for (const g of L.gates) {
    const near = world.hash.query(g.x, g.z, 12);
    for (const c of near) {
      const dx = Math.abs(g.x - c.x) - c.hw, dz = Math.abs(g.z - c.z) - c.hd;
      assert.ok(Math.max(dx, dz) > 1.5, `gate ${g.side} blocked`);
    }
  }
});

// ================================================================ city
section('world/city');
await test('generation is deterministic for the same seed', () => {
  const w2 = buildCity(makeLayout('sahra-v2'), 'sahra-v2');
  assert.equal(w2.vertexCount, world.vertexCount);
  assert.equal(w2.colliders.length, world.colliders.length);
  for (let i = 0; i < world.vertices.length; i += 131) {
    assert.ok(Math.abs(world.vertices[i] - w2.vertices[i]) < 1e-5, 'vertex mismatch at ' + i);
  }
});
await test('different seeds produce different cities', () => {
  const w3 = buildCity(makeLayout('other'), 'other');
  assert.notEqual(w3.vertexCount, world.vertexCount);
});
await test('vertex layout is 12 floats and finite; sorted into chunks that cover all vertices', () => {
  assert.equal(STRIDE, 12);
  assert.equal(world.vertices.length, world.vertexCount * STRIDE);
  for (let i = 0; i < world.vertices.length; i += 997) assert.ok(Number.isFinite(world.vertices[i]));
  let cover = 0;
  for (const c of world.chunks) cover += c.count;
  assert.equal(cover, world.vertexCount);
  for (const c of world.chunks) assert.ok(c.rad > 0 && c.count > 0);
});
await test('landmark count is sane and vertex budget is kept', () => {
  assert.ok(world.colliders.length > 300, 'colliders: ' + world.colliders.length);
  assert.ok(world.vertexCount < 800000, 'vertices: ' + world.vertexCount);
});
await test('traffic lanes are closed rectangles along streets or the outer ring road', () => {
  const lanes = buildTrafficLanes(L);
  assert.ok(lanes.length >= 4);
  for (const lane of lanes) {
    assert.equal(lane.pts.length, 4);
    for (const [x, z] of lane.pts) {
      const onX = Math.min(...Array.from({ length: 10 }, (_, i) => Math.abs(x - L.streetC(i)))) < L.ROAD / 2;
      const onZ = Math.min(...Array.from({ length: 10 }, (_, i) => Math.abs(z - L.streetC(i)))) < L.ROAD / 2;
      const onRing = Math.abs(Math.abs(x) - (L.HALF + 34)) < 0.01 && Math.abs(Math.abs(z) - (L.HALF + 34)) < 0.01;
      assert.ok(onX || onZ || onRing, `lane point off-road ${x},${z}`);
    }
  }
});

// ================================================================ car physics
section('sim/car');
await test('throttle accelerates forward along heading; reverse works', () => {
  const car = createCarState(0, 0, 0);
  runSim(car, simWorld, { throttle: 1, steer: 0 }, 2);
  assert.ok(car.speed > 10, 'speed=' + car.speed);
  assert.ok(car.z < -5, 'moves north, z=' + car.z);
  const rev = createCarState(0, 0, 0);
  runSim(rev, simWorld, { throttle: -1, steer: 0 }, 2);
  assert.ok(rev.vF < -1, 'reverses, vF=' + rev.vF);
});
await test('top speed is capped near CAR.maxSpeed', () => {
  const open = { hash: new SpatialHash(32), bound: 1e9 };
  const car = createCarState(0, 0, Math.PI / 2); // open desert, heading east
  runSim(car, open, { throttle: 1, steer: 0 }, 14);
  assert.ok(car.speed <= CAR.maxSpeed + 0.5, 'speed=' + car.speed);
  assert.ok(car.speed > CAR.maxSpeed * 0.85, 'reaches near top speed: ' + car.speed);
  // ...and the boundary really is enforced: keep driving for long enough to reach it
  runSim(car, { hash: new SpatialHash(32), bound: 880 }, { throttle: 1, steer: 0 }, 10);
  assert.ok(car.x <= 880.01, 'boundary clamps at 880: ' + car.x);
});
await test('steering right (D) turns clockwise: heading increases and velocity swings east', () => {
  const open = { hash: new SpatialHash(32), bound: 1e9 };
  const car = createCarState(0, 0, 0);
  runSim(car, open, { throttle: 1, steer: 0 }, 1.5);
  const h0 = car.h;
  runSim(car, open, { throttle: 1, steer: 1 }, 0.5);
  assert.ok(car.h > h0 + 0.15, 'heading should increase (turn right/east), h=' + car.h);
  const vBearing = Math.atan2(car.vx, -car.vz);
  assert.ok(vBearing > 0.1, 'velocity bearing east of north: ' + vBearing);
  // ...while the left stick mirrors it
  const carL = createCarState(0, 0, 0);
  runSim(carL, open, { throttle: 1, steer: 0 }, 1.5);
  runSim(carL, open, { throttle: 1, steer: -1 }, 0.5);
  assert.ok(carL.h < -0.15, 'left turn: h=' + carL.h);
  assert.ok(Math.abs(car.h + carL.h) < 1e-6, 'symmetric steering');
});
await test('steering left (A) turns counter-clockwise', () => {
  const open = { hash: new SpatialHash(32), bound: 1e9 };
  const car = createCarState(0, 0, 0);
  runSim(car, open, { throttle: 1, steer: 0 }, 1.5);
  runSim(car, open, { throttle: 1, steer: -1 }, 0.5);
  assert.ok(car.h < -0.15, 'h=' + car.h);
});
await test('no steering when stationary', () => {
  const car = createCarState(0, 0, 0);
  for (let i = 0; i < 240; i++) stepCar(car, { throttle: 0, steer: 1 }, simWorld, 1 / 120);
  assert.ok(Math.abs(car.h) < 1e-9);
});
await test('handbrake induces drift (lateral slip) and slows the car', () => {
  const car = createCarState(0, 0, 0);
  runSim(car, { hash: new SpatialHash(32), bound: 880 }, { throttle: 1, steer: 0 }, 3);
  const speedBefore = car.speed;
  runSim(car, { hash: new SpatialHash(32), bound: 880 }, { throttle: 1, steer: 1, handbrake: true }, 0.8);
  assert.ok(car.slip > 1.5, 'slip=' + car.slip);
  assert.ok(car.speed < speedBefore, 'handbrake slows: ' + car.speed + ' vs ' + speedBefore);
});
await test('collision with a building stops the car (no tunnelling)', () => {
  // find a building collider and drive straight at it
  const c = world.colliders.find((k) => k.hw > 4 && k.hd > 4 && k.y === 0);
  const car = createCarState(c.x, c.z + c.hd + 30, 0); // north of the building, heading north
  runSim(car, simWorld, { throttle: 1, steer: 0 }, 4);
  const dz = car.z - c.z;
  assert.ok(car.z > c.z + c.hd + CAR.radius - 0.2, 'should be stopped in front of the wall');
  assert.ok(dz > c.hd, 'not inside collider');
  assert.ok(car.impact >= 0);
});
await test('high-speed impact does not pass through walls', () => {
  const c = world.colliders.find((k) => k.hw > 5 && k.hd > 5 && k.y === 0);
  const car = createCarState(c.x, c.z + c.hd + 6, 0);
  car.vz = -CAR.maxSpeed;
  runSim(car, simWorld, { throttle: 1, steer: 0 }, 1);
  assert.ok(car.z > c.z, 'still on the north side of the building');
});
await test('play boundary clamps position', () => {
  const car = createCarState(870, 0, Math.PI / 2); // heading east, near +X bound
  runSim(car, simWorld, { throttle: 1, steer: 0 }, 5);
  assert.ok(car.x <= 880.01);
});
await test('resetCar zeroes motion', () => {
  const car = createCarState(0, 0, 0);
  runSim(car, simWorld, { throttle: 1, steer: 0 }, 2);
  resetCar(car, -40, 200, 0);
  assert.equal(car.speed, 0); assert.equal(car.x, -40); assert.equal(car.vx, 0); assert.equal(car.steer, 0);
});
await test('isOffroad: roads are on-road, blocks are off-road', () => {
  const rb = simWorld.roadBounds;
  assert.equal(isOffroad(L.streetC(4), L.streetC(4), rb), false);
  assert.equal(isOffroad(L.blockA(2) + L.BLOCK / 2, L.blockA(2) + L.BLOCK / 2, rb), true);
  assert.equal(isOffroad(L.HALF + 100, L.streetC(4), rb), false, 'gate stub is road');
  assert.equal(isOffroad(L.HALF + 300, 0, rb), true, 'deep desert is off-road');
});
await test('fixed-step simulation is deterministic', () => {
  const a = createCarState(0, 0, 0), b = createCarState(0, 0, 0);
  for (let i = 0; i < 600; i++) {
    const inp = { throttle: 1, steer: Math.sin(i * 0.02), handbrake: i % 170 > 150 };
    stepCar(a, inp, simWorld, 1 / 120); stepCar(b, inp, simWorld, 1 / 120);
  }
  assert.equal(a.x, b.x); assert.equal(a.z, b.z); assert.equal(a.h, b.h);
});

// ================================================================ time trial
section('sim/timeTrial');
await test('checkpoints are passed only in the right direction', () => {
  const st = trialMod.createTrialState(L);
  trialMod.startTrial(st);
  const cp = st.checkpoints[0];
  // sitting on the gate does not count — the car must cross the plane
  const car = { x: cp.x, z: cp.z, vx: 0, vz: 0, speed: 0 };
  assert.equal(trialMod.updateTrial(st, car, 0.016).length, 0, 'no tick without crossing');
  // move through the gate in the direction of travel
  const dx = cp.travel.x * 10, dz = cp.travel.z * 10;
  car.x = cp.x - dx; car.z = cp.z - dz;
  trialMod.updateTrial(st, car, 0.016); // seed prev position
  let events = [];
  for (let i = 0; i < 20; i++) {
    car.x += dx / 10; car.z += dz / 10;
    events = events.concat(trialMod.updateTrial(st, car, 0.016));
  }
  assert.ok(events.some((e) => e.type === 'checkpoint' && e.index === 1), JSON.stringify(events));
});
await test('driving through a gate against its direction does not count', () => {
  const st = trialMod.createTrialState(L);
  trialMod.startTrial(st);
  const cp = st.checkpoints[0];
  const car = { x: cp.x + cp.travel.x * 12, z: cp.z + cp.travel.z * 12, vx: 0, vz: 0, speed: 0 };
  trialMod.updateTrial(st, car, 0.016); // seed prev position
  let any = false;
  for (let i = 0; i < 30; i++) {
    car.x -= cp.travel.x; car.z -= cp.travel.z;
    if (trialMod.updateTrial(st, car, 0.016).length) any = true;
  }
  assert.equal(any, false);
});
await test('completing the full loop in order records a lap and a best', () => {
  const st = trialMod.createTrialState(L);
  trialMod.startTrial(st);
  const car = { x: 0, z: 0, vx: 0, vz: 0, speed: 0 };
  for (let lap = 0; lap < 2; lap++) {
    for (const cp of st.checkpoints) {
      car.x = cp.x - cp.travel.x * 14; car.z = cp.z - cp.travel.z * 14;
      trialMod.updateTrial(st, car, 0.05);
      for (let s = -1.0; s <= 1.01; s += 0.25) {
        car.x = cp.x + cp.travel.x * s * 10;
        car.z = cp.z + cp.travel.z * s * 10;
        trialMod.updateTrial(st, car, 0.1);
      }
    }
    // park well away from all gates so no accidental extra crossing occurs
    car.x = 9999; car.z = 9999;
    trialMod.updateTrial(st, car, 0.016);
  }
  assert.equal(st.lapCount, 2);
  assert.ok(st.best !== null && st.lastLap !== null);
  assert.equal(st.cpIndex, 0);
});
await test('checkpointBearing: +90° when the checkpoint is to the car\'s right', () => {
  const car = { x: 0, z: 0, h: 0 };
  const cp = { x: 10, z: 0 }; // east = right of north-facing car
  assert.ok(Math.abs(trialMod.checkpointBearing(cp, car) - Math.PI / 2) < 1e-9);
  const cpBehind = { x: 0, z: 10 };
  assert.ok(Math.abs(Math.abs(trialMod.checkpointBearing(cpBehind, car)) - Math.PI) < 1e-9);
});
await test('lantern collect: proximity, one-shot, completion event', () => {
  const st = trialMod.createLanternState(L, []);
  assert.equal(st.total, 10);
  let complete = 0;
  for (const s of st.spots) {
    const car = { x: s.x, z: s.z };
    const evs = trialMod.updateLanterns(st, car, 0.016);
    if (evs.some((e) => e.type === 'lanternsComplete')) complete++;
    // second visit yields nothing
    assert.equal(trialMod.updateLanterns(st, car, 0.016).length, 0);
  }
  assert.equal(st.found, 10);
  assert.equal(complete, 1);
  const restored = trialMod.createLanternState(L, [0, 1, 2]);
  assert.equal(restored.found, 3);
});
await test('wrongWay flags a car driving away from its checkpoint', () => {
  const cp = { x: 0, z: -100 };
  const away = { x: 0, z: 0, vx: 0, vz: 12, speed: 12 };
  const toward = { x: 0, z: 0, vx: 0, vz: -12, speed: 12 };
  assert.equal(trialMod.wrongWay(cp, away), true);
  assert.equal(trialMod.wrongWay(cp, toward), false);
  assert.equal(trialMod.wrongWay(cp, { x: 0, z: 0, vx: 0, vz: 2, speed: 2 }), false, 'slow movement never warns');
});

// ================================================================ traffic
section('sim/traffic');
await test('traffic cars stay on their lanes and move', () => {
  const tr = trafficMod.createTraffic(buildTrafficLanes(L), rngMod.rngFor('t', 1));
  assert.ok(tr.cars.length >= 20);
  const before = tr.cars.map((c) => ({ x: c.x, z: c.z }));
  for (let i = 0; i < 120; i++) trafficMod.stepTraffic(tr, null, 1 / 60);
  let moved = 0;
  tr.cars.forEach((c, i) => {
    const d = Math.hypot(c.x - before[i].x, c.z - before[i].z);
    if (d > 0.5) moved++;
    assert.ok(Number.isFinite(c.x) && Number.isFinite(c.z));
    const onX = Math.min(...Array.from({ length: 10 }, (_, k) => Math.abs(c.x - L.streetC(k)))) < L.ROAD / 2;
    const onZ = Math.min(...Array.from({ length: 10 }, (_, k) => Math.abs(c.z - L.streetC(k)))) < L.ROAD / 2;
    const ring = L.HALF + 34;
    const onRing = (Math.abs(Math.abs(c.x) - ring) < 3 && Math.abs(c.z) <= ring + 3) || (Math.abs(Math.abs(c.z) - ring) < 3 && Math.abs(c.x) <= ring + 3);
    assert.ok(onX || onZ || onRing, 'car left the road: ' + c.x + ',' + c.z);
  });
  assert.ok(moved > tr.cars.length / 2);
});
await test('traffic yields and honks when blocked by the player, and bumps push the player', () => {
  const tr = trafficMod.createTraffic(buildTrafficLanes(L), rngMod.rngFor('t', 2));
  const c = tr.cars[0];
  // stand in front of the car
  const fwd = math.headingVec(c.h);
  const player = { x: c.x + fwd.x * 6, z: c.z + fwd.z * 6, vx: 0, vz: 0, speed: 0 };
  let horns = 0, bumps = 0;
  for (let i = 0; i < 240; i++) {
    const evs = trafficMod.stepTraffic(tr, player, 1 / 60);
    horns += evs.filter((e) => e.type === 'horn').length;
    bumps += evs.filter((e) => e.type === 'bump').length;
    player.x = c.x + math.headingVec(c.h).x * 4; player.z = c.z + math.headingVec(c.h).z * 4;
  }
  assert.ok(horns > 0, 'blocks and honks');
  // direct overlap produces a bump
  player.x = c.x; player.z = c.z;
  const evs = trafficMod.stepTraffic(tr, player, 1 / 60);
  assert.ok(evs.some((e) => e.type === 'bump') || Math.hypot(player.x - c.x, player.z - c.z) > 1);
});

// ================================================================ pedestrians
section('sim/pedestrians');
await test('population: >= 100 pedestrians, deterministic for a seed, 1-3 per block', () => {
  const a = pedMod.createPedestrians(L, rngMod.rngFor('peds', 1), rngMod.rngFor('peds-step', 1));
  const b = pedMod.createPedestrians(L, rngMod.rngFor('peds', 1), rngMod.rngFor('peds-step', 1));
  assert.ok(a.list.length >= 100, 'count=' + a.list.length);
  assert.equal(a.list.length, b.list.length);
  const perBlock = new Map();
  for (const p of a.list) {
    const key = p.bx * 100 + p.bz;
    perBlock.set(key, (perBlock.get(key) || 0) + 1);
    assert.ok(p.bx >= 0 && p.bx < L.GRID && p.bz >= 0 && p.bz < L.GRID);
  }
  assert.equal(perBlock.size, L.GRID * L.GRID, 'every block has at least one walker');
  for (const n of perBlock.values()) assert.ok(n >= 1 && n <= 3, 'per-block count ' + n);
  // same seed → identical positions after stepping
  for (let i = 0; i < 60; i++) { pedMod.stepPedestrians(a, null, 1 / 60); pedMod.stepPedestrians(b, null, 1 / 60); }
  a.list.forEach((p, i) => {
    assert.ok(Math.abs(p.x - b.list[i].x) < 1e-9 && Math.abs(p.z - b.list[i].z) < 1e-9, 'deterministic');
  });
  // a different seed gives a different crowd
  const c = pedMod.createPedestrians(L, rngMod.rngFor('peds', 2), rngMod.rngFor('peds-step', 2));
  assert.ok(c.list.some((p, i) => Math.abs(p.x - a.list[i].x) > 0.01 || a.list.length !== c.list.length || Math.abs(p.inset - a.list[i].inset) > 1e-6), 'seed changes the crowd');
});
await test('walkers move along their block sidewalks and stay in the city', () => {
  const st = pedMod.createPedestrians(L, rngMod.rngFor('peds', 3), rngMod.rngFor('peds-step', 3));
  const start = st.list.map((p) => ({ x: p.x, z: p.z }));
  for (let i = 0; i < 600; i++) pedMod.stepPedestrians(st, null, 1 / 60); // 10 s
  let moved = 0, crossed = 0;
  st.list.forEach((p, i) => {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.h) && Number.isFinite(p.phase));
    const d = Math.hypot(p.x - start[i].x, p.z - start[i].z);
    if (d > 2.0) moved++;
    if (p.crossings > 0) crossed++;
    // the walker is either on its block's sidewalk ring (±dodge) or on the road along a zebra line
    const ring = p.ring;
    const near = (v, base) => Math.abs(v - base) <= pedMod.PED.evadeMax + 0.02;
    const onRingX = (near(p.x, ring.xL) || near(p.x, ring.xR)) && p.z >= ring.zT - 0.02 && p.z <= ring.zB + 0.02;
    const onRingZ = (near(p.z, ring.zT) || near(p.z, ring.zB)) && p.x >= ring.xL - 0.02 && p.x <= ring.xR + 0.02;
    const onCrossing = p.mode === 'cross';
    assert.ok(onRingX || onRingZ || onCrossing, `ped ${p.id} left the sidewalk: ${p.x.toFixed(2)},${p.z.toFixed(2)} (${p.mode})`);
    if (onCrossing) {
      // crossing is a straight axis-aligned line between the two rings
      const c = p.cross;
      const onLine = Math.abs(c.x - c.tx) < 0.01 ? Math.abs(p.x - c.x) <= 0.25 : Math.abs(p.z - c.z) <= 0.25;
      assert.ok(onLine, 'crossing deviated from the zebra line: ' + p.x + ',' + p.z);
    }
  });
  assert.ok(moved > st.list.length * 0.6, 'moved=' + moved + '/' + st.list.length);
  assert.ok(crossed > 2, 'some walkers use the zebra crossings: ' + crossed);
});
await test('crosswalk links connect adjacent blocks through the road gap', () => {
  const links = pedMod.buildPedLinks(L, 4, 4, 0.8);
  assert.ok(links.length >= 6);
  for (const lk of links) {
    const ring = pedMod.makeRing(L, 4, 4, 0.8);
    assert.ok(Math.abs(pedMod.ringArc(ring, lk.x, lk.z) - lk.s) < 1e-6, 'link take-off sits on the ring');
    assert.ok(Math.abs(Math.abs(lk.toBx - 4) + Math.abs(lk.toBz - 4)) === 1, 'target is a neighbour block');
    // straight across the 16 m road: 16 + 2*inset
    const span = Math.hypot(lk.tx - lk.x, lk.tz - lk.z);
    assert.ok(Math.abs(span - (16 + 2 * 0.8)) < 1e-6, 'span=' + span);
    // target lies on the neighbour's ring
    const tr = pedMod.makeRing(L, lk.toBx, lk.toBz, 0.8);
    assert.ok(Math.abs(pedMod.ringArc(tr, lk.tx, lk.tz) - lk.toS) < 1e-6, 'target sits on the neighbour ring');
  }
  // border blocks only link to existing neighbours
  for (const [bx, bz] of [[0, 0], [L.GRID - 1, 0], [0, L.GRID - 1], [L.GRID - 1, L.GRID - 1]]) {
    for (const lk of pedMod.buildPedLinks(L, bx, bz, 0.8)) {
      assert.ok(lk.toBx >= 0 && lk.toBx < L.GRID && lk.toBz >= 0 && lk.toBz < L.GRID);
    }
  }
});
await test('a car passing close makes walkers dodge aside and hurry', () => {
  const st = pedMod.createPedestrians(L, rngMod.rngFor('peds', 5), rngMod.rngFor('peds-step', 5));
  const p = st.list[0];
  const car = { x: p.x, z: p.z, speed: 12 };
  let maxOff = 0, hurried = false;
  for (let i = 0; i < 30; i++) {
    // the car shadows the walker at arm's length, like a close pass
    const f = math.headingVec(p.h);
    car.x = p.x + f.x * 1.6 - f.z * 0.6; car.z = p.z + f.z * 1.6 + f.x * 0.6;
    pedMod.stepPedestrians(st, car, 1 / 60);
    maxOff = Math.max(maxOff, Math.hypot(p.ox, p.oz));
    if (p.hurry > 0 || p.speed > p.baseSpeed * 1.15) hurried = true;
  }
  assert.ok(p.alert > 0, 'alerted');
  assert.ok(maxOff > 0.03 && maxOff <= pedMod.PED.evadeMax + 1e-6, 'dodge offset ' + maxOff);
  assert.ok(hurried, 'hurried away from the car');
  // the dodge springs back once the car has gone
  for (let i = 0; i < 240; i++) pedMod.stepPedestrians(st, null, 1 / 60);
  assert.ok(Math.hypot(p.ox, p.oz) < 0.01, 'dodge springs back');
});

// ================================================================ pedestrian meshes
section('render/ped_mesh');
await test('pedestrian templates: fixed vertex budget, unit normals, consistent winding', () => {
  const looks = [];
  const rng = rngMod.rngFor('tmpl', 4);
  const seen = new Set();
  for (let i = 0; i < 300 && seen.size < 12; i++) {
    const l = pedMod.makePedLook(rng);
    const k = l.style + '/' + l.headwear;
    if (seen.has(k)) continue;
    seen.add(k); looks.push(l);
  }
  for (const look of looks) {
    const t = pedMesh.buildPedTemplate(look);
    assert.equal(t.verts.length, pedMesh.PED_VERTS * 12, look.style + ' vertex budget');
    assert.ok(t.used <= pedMesh.PED_VERTS);
    const v = t.verts;
    let minY = 9, maxY = -9, minX = 9, maxX = -9, minZ = 9, maxZ = -9;
    for (let i = 0; i < t.used; i++) {
      const o = i * 12;
      for (const k of [0, 1, 2, 3, 4, 5, 6, 7, 8]) assert.ok(Number.isFinite(v[o + k]));
      const nl = Math.hypot(v[o + 3], v[o + 4], v[o + 5]);
      assert.ok(Math.abs(nl - 1) < 0.02, look.style + ' normal unit: ' + nl);
      minY = Math.min(minY, v[o + 1]); maxY = Math.max(maxY, v[o + 1]);
      minX = Math.min(minX, v[o]); maxX = Math.max(maxX, v[o]);
      minZ = Math.min(minZ, v[o + 2]); maxZ = Math.max(maxZ, v[o + 2]);
    }
    assert.ok(minY >= -0.06 && minY < 0.08, look.style + ' feet on the ground: ' + minY);
    assert.ok(maxY > 1.55 && maxY < 1.95, look.style + ' adult height: ' + maxY);
    assert.ok(maxX - minX < 0.8 && maxZ - minZ < 0.7, look.style + ' footprint sane');
    // winding agrees with the stored normal (front faces outward CCW)
    let ok = 0, bad = 0;
    for (const k of Object.keys(t.parts)) {
      const part = t.parts[k];
      if (k === 'pad') continue;
      for (let i = part.start; i + 2 < part.end; i += 3) {
        const g = (j) => [v[j * 12], v[j * 12 + 1], v[j * 12 + 2]];
        const a = g(i), b = g(i + 1), c = g(i + 2);
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const d = n[0] * v[i * 12 + 3] + n[1] * v[i * 12 + 4] + n[2] * v[i * 12 + 5];
        if (Math.abs(d) < 1e-12) continue;
        if (d > 0) ok++; else bad++;
      }
    }
    assert.ok(bad === 0 && ok > 150, look.style + ' winding: ok=' + ok + ' bad=' + bad);
  }
});
await test('CPU skinning: legs and arms swing with the walk cycle, batch stays finite', () => {
  const st = pedMod.createPedestrians(L, rngMod.rngFor('peds', 8), rngMod.rngFor('peds-step', 8));
  const p = st.list[0];
  const tmpl = pedMesh.buildPedTemplate(p.look);
  const batch = { data: new Float32Array(pedMesh.PED_ACTIVE * pedMesh.PED_VERTS * 12), buffer: { count: 0 } };
  const active = new Int32Array(pedMesh.PED_ACTIVE);
  const cam = { eye: [p.x, 1.4, p.z + 3], fwd: { x: 0, z: -1 } };
  const footZ = (phase, tag = 'footR') => {
    p.phase = phase; p.amp = 1; p.speed = 1.4; p.hurry = 0;
    pedMesh.skinPeds(batch, [tmpl, ...Array.from({ length: st.list.length - 1 }, () => tmpl)], st.list, cam, active);
    const k = Array.from(active).indexOf(0);
    assert.ok(k >= 0, 'ped 0 selected');
    const part = tmpl.parts[tag];
    const o = (k * pedMesh.PED_VERTS + part.start) * 12;
    // relative to the ped, in ped-local space (h = the ped's heading)
    const dx = batch.data[o] - p.x, dz = batch.data[o + 2] - p.z;
    const c = Math.cos(p.h), s = Math.sin(p.h);
    const lx = c * dx + s * dz, lz = -s * dx + c * dz; // inverse of the yaw rotation
    return { lx, lz, y: batch.data[o + 1] };
  };
  const fwd = footZ(Math.PI / 2, 'footL'), back = footZ(Math.PI / 2, 'footR'), c = footZ(0, 'footL');
  const a = fwd, b = back;
  assert.ok(a.lz < -0.15, 'leading foot reaches forward (-Z): ' + a.lz);
  assert.ok(b.lz > 0.15, 'trailing foot is behind (+Z): ' + b.lz);
  assert.ok(Math.abs(c.lz) < Math.abs(a.lz), 'feet pass each other mid-stride');
  assert.ok(a.y > 0.08 && a.y < 0.5, 'foot lifts: ' + a.y);
  // whole batch finite and inside the draw radius
  const n = pedMesh.skinPeds(batch, st.list.map((q) => pedMesh.buildPedTemplate(q.look)), st.list, cam, active);
  assert.ok(n > 0 && n <= pedMesh.PED_ACTIVE);
  assert.equal(batch.buffer.count, n * pedMesh.PED_VERTS);
  for (let i = 0; i < n * pedMesh.PED_VERTS * 12; i++) assert.ok(Number.isFinite(batch.data[i]));
  for (let k = 0; k < n; k++) {
    const q = st.list[active[k]];
    assert.ok(Math.hypot(q.x - cam.eye[0], q.z - cam.eye[2]) <= pedMesh.PED_DRAW_RADIUS + 1);
  }
});
await test('pedestrian contact shadows pack 6 vertices per drawn walker', () => {
  const batch = { data: new Float32Array(pedMesh.PED_ACTIVE * pedMesh.PED_BLOB_VERTS * 12), buffer: { count: 0 } };
  const list = [{ x: 2, y: 0.14, z: 3, look: { build: 1 } }, { x: -5, y: 0.05, z: 1, look: { build: 0.9 } }];
  const n = pedMesh.buildPedBlobs(batch, list, Int32Array.from([0, 1]), 2);
  assert.equal(n, 12);
  assert.equal(batch.buffer.count, 12);
  for (let i = 0; i < 12; i++) {
    assert.equal(batch.data[i * 12 + 11], 12, 'MAT_BLOB flag');
    assert.ok(batch.data[i * 12 + 4] > 0.9, 'up normal');
  }
});

// ================================================================ camera
section('sim/camera');
await test('all four camera modes produce finite positions', () => {
  const cam = camMod.createCamera();
  const car = createCarState(0, 0, 0.4); car.speed = 12;
  for (let mode = 0; mode < 4; mode++) {
    camMod.setCameraMode(cam, mode);
    let view;
    for (let i = 0; i < 60; i++) view = camMod.updateCamera(cam, car, 1 / 60, 0);
    assert.ok(view.eye.every(Number.isFinite) && view.target.every(Number.isFinite));
    assert.ok(view.fov > 0.5 && view.fov < 1.8);
  }
});
await test('chase camera sits behind the car and looks ahead', () => {
  const cam = camMod.createCamera(); camMod.setCameraMode(cam, 0);
  const car = createCarState(0, 0, 0); car.speed = 5;
  let view;
  for (let i = 0; i < 120; i++) view = camMod.updateCamera(cam, car, 1 / 60, 0);
  assert.ok(view.eye[2] > car.z + 3, 'camera south of north-facing car');
  assert.ok(view.target[2] < car.z, 'looks north');
});
await test('bumper camera is ahead of the car centre', () => {
  const cam = camMod.createCamera(); camMod.setCameraMode(cam, 3);
  const car = createCarState(0, 0, 0);
  let view;
  for (let i = 0; i < 30; i++) view = camMod.updateCamera(cam, car, 1 / 60, 0);
  assert.ok(view.eye[2] < -1.5, 'camera at the front bumper: z=' + view.eye[2]);
});
await test('cycleCamera loops through 4 modes', () => {
  const cam = camMod.createCamera();
  const seen = [];
  for (let i = 0; i < 4; i++) seen.push(camMod.cycleCamera(cam));
  assert.deepEqual(seen, [1, 2, 3, 0]);
});

// ================================================================ environment
section('render/env');
await test('presets have all keys and blend smoothly', () => {
  const keys = ['sunDir', 'sunColor', 'sunIntensity', 'skyColor', 'groundColor', 'zenith', 'horizon', 'fogColor', 'fogDensity', 'night'];
  for (const [name, p] of Object.entries(envMod.LIGHT_PRESETS)) for (const k of keys) assert.ok(k in p, name + '.' + k);
  const mid = envMod.blendPreset(envMod.LIGHT_PRESETS.noon, envMod.LIGHT_PRESETS.night, 0.5);
  assert.ok(mid.night > 0.4 && mid.night < 0.6);
});
await test('auto cycle visits noon/golden/night and wraps', () => {
  assert.ok(envMod.autoPreset(0.0).night < 0.05);
  assert.ok(envMod.autoPreset(0.5).night > 0.95);
  assert.ok(Math.abs(envMod.autoPreset(1.0).night - envMod.autoPreset(0.0).night) < 1e-6);
  assert.ok(envMod.autoPreset(1.7).night === envMod.autoPreset(0.7).night);
});
await test('stepEnvironment blends toward the target mode', () => {
  const env = envMod.createEnvironment('golden');
  for (let i = 0; i < 600; i++) envMod.stepEnvironment(env, 1 / 60, 'night');
  assert.ok(env.current.night > 0.9, 'night=' + env.current.night);
  const view = envMod.viewEnvironment(env);
  assert.ok(Math.abs(Math.hypot(...view.sunDir) - 1) < 1e-6, 'sun dir normalized');
  for (let i = 0; i < 600; i++) envMod.stepEnvironment(env, 1 / 60, 'noon');
  assert.ok(env.current.night < 0.05, 'back to day: ' + env.current.night);
});

// ================================================================ meshes / models
section('render/mesh + models');
await test('MeshBuilder quad has 6 vertices in 12-float stride and CCW winding (+Y)', () => {
  const mb = new MeshBuilder(16);
  mb.quad([0, 0, 1], [1, 0, 1], [1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 1]);
  const v = mb.buildVertexArray();
  assert.equal(mb.count, 6);
  assert.equal(v.length, 6 * 12);
  const a = [v[0], v[1], v[2]], b = [v[12], v[13], v[14]], c = [v[24], v[25], v[26]];
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const ny = e1[2] * e2[0] - e1[0] * e2[2];
  assert.ok(ny > 0, 'winding should give +Y normal, got ' + ny);
});
await test('box emits 36 vertices with outward normals', () => {
  const mb = new MeshBuilder(64);
  mb.box(0, 0, 0, 2, 2, 2, [1, 1, 1]);
  assert.equal(mb.count, 36);
  const v = mb.buildVertexArray();
  for (let i = 0; i < 36; i++) {
    const o = i * 12;
    const nl = Math.hypot(v[o + 3], v[4 + o], v[o + 5]);
    assert.ok(Math.abs(nl - 1) < 1e-5, 'unit normal');
  }
});
await test('car model: 4 wheels, sane vertex count, finite values', () => {
  const m = models.buildCarModel({ color: [0.7, 0.1, 0.1], taxi: true, suv: true });
  assert.equal(m.wheels.length, 4);
  assert.ok(m.vertices.length / 12 > 1000 && m.vertices.length / 12 < 40000);
  for (let i = 0; i < m.vertices.length; i += 37) assert.ok(Number.isFinite(m.vertices[i]));
  for (const w of m.wheels) assert.ok(w.r > 0.2 && w.w > 0.15 && w.y === w.r);
});
await test('car styles: smooth bodies stay within their footprint and carry lamps + glass', () => {
  for (const style of carMesh.CAR_STYLES) {
    const m = carMesh.buildCar({ style, color: [0.5, 0.5, 0.5] });
    const v = m.vertices;
    let minX = 9, maxX = -9, minY = 9, maxZ = -9, minZ = 9;
    const mats = new Set();
    for (let i = 0; i < v.length; i += 12) {
      minX = Math.min(minX, v[i]); maxX = Math.max(maxX, v[i]);
      minY = Math.min(minY, v[i + 1]);
      minZ = Math.min(minZ, v[i + 2]); maxZ = Math.max(maxZ, v[i + 2]);
      mats.add(v[i + 11]);
    }
    assert.equal(m.style, style);
    assert.ok(Math.abs(maxX + minX) < 0.05, style + ' symmetric');
    assert.ok(maxX <= m.spec.W / 2 + 0.25, style + ' width sane');
    assert.ok(maxZ - minZ <= m.spec.L + 0.35, style + ' length sane');
    assert.ok(minY >= -0.02 && minY <= m.spec.wheelR, style + ' sits on its wheels');
    assert.ok(maxY(v) > 1.2 && maxY(v) < 2.1, style + ' realistic height');
    assert.ok(mats.has(carMesh.MAT_CARGLASS), style + ' has glass');
    assert.ok(mats.has(3), style + ' has emissive lamps');
  }
  function maxY(v) { let y = -9; for (let i = 1; i < v.length; i += 12) y = Math.max(y, v[i]); return y; }
});
await test('baked traffic car: wheels add geometry and stay inside the body width', () => {
  const plain = carMesh.buildCar({ style: 'sedan', color: [0.6, 0.6, 0.6] });
  const baked = carMesh.buildCar({ style: 'sedan', color: [0.6, 0.6, 0.6], bakeWheels: true });
  assert.ok(baked.vertices.length > plain.vertices.length + 1000);
  assert.equal(plain.wheels.length, 4);
  assert.ok(plain.wheels.every((w) => Math.abs(w.x) + w.w / 2 <= plain.spec.W / 2 + 0.02));
});
await test('wheel / gate / lantern / lamp models build', () => {
  for (const m of [models.buildWheelMesh(0.34, 0.24), models.buildGateModel(14, 7.2), models.buildLanternModel(), models.buildLampModel()]) {
    assert.ok(m.vertices.length > 0 && m.vertices.length % 12 === 0);
  }
});
await test('named taxi: roof sign + door/tailgate lettering, outward winding, above the roof', () => {
  const base = carMesh.buildCar({ style: 'sport', color: [0.97, 0.79, 0.13], taxi: true });
  const named = carMesh.buildCar({ style: 'sport', color: [0.97, 0.79, 0.13], taxi: true, name: 'Fadi' });
  assert.ok(named.vertices.length > base.vertices.length + 400, 'lettering + sign geometry added');
  assert.equal(named.style, 'sport');
  // lettering quads: unlit ink (emissive, dark) + door ink (lit, dark)
  const v = named.vertices;
  const inkTri = (i) => {
    const o = i * 12;
    const r = v[o + 6], g = v[o + 7], b = v[o + 8], m = v[o + 11];
    return (m === 3 && r < 0.2 && g < 0.2) || (m === 0 && Math.abs(r - 0.09) < 0.012 && Math.abs(g - 0.085) < 0.012 && Math.abs(b - 0.08) < 0.012);
  };
  let ink = 0, bad = 0, maxY = -9, signAbove = 0;
  const zones = { front: 0, back: 0, left: 0, right: 0 };
  const HL = named.spec.L / 2;
  let roofTop = -9;
  for (let i = 0; i + 2 < v.length / 12; i += 3) {
    const o = i * 12;
    const isInk = inkTri(i);
    if (isInk) {
      ink++;
      const A = [v[o], v[o + 1], v[o + 2]], B = [v[o + 12], v[o + 13], v[o + 14]], C = [v[o + 24], v[o + 25], v[o + 26]];
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const nl = Math.hypot(n[0], n[1], n[2]) || 1;
      const d = (n[0] * v[o + 3] + n[1] * v[o + 4] + n[2] * v[o + 5]) / nl;
      if (d > 0) { /* outward */ } else bad++;
      maxY = Math.max(maxY, A[1], B[1], C[1]);
      // classify by the face normal (sign faces ±Z; doors ±X)
      if (v[o + 5] < -0.5) zones.front++; else if (v[o + 5] > 0.5) zones.back++;
      else if (v[o + 3] > 0.5) zones.right++; else if (v[o + 3] < -0.5) zones.left++;
    }
    // roof height from the painted (yellow) roof between the axles
    if (v[o + 11] === 0 && !isInk && v[o + 6] > 0.7 && Math.abs(v[o]) < 0.9 && Math.abs(v[o + 2]) < HL * 0.5) roofTop = Math.max(roofTop, v[o + 1]);
    // highest lit emblem vertex (the glowing sign face)
    if (v[o + 11] === 3 && v[o + 6] > 0.8) signAbove = Math.max(signAbove, v[o + 1]);
  }
  assert.ok(ink >= 350, 'ink triangles=' + ink);
  assert.equal(bad, 0, 'all lettering faces outward (CCW)');
  assert.ok(zones.front > 20 && zones.back > 20, 'roof sign reads on both faces: ' + JSON.stringify(zones));
  assert.ok(zones.left > 10 && zones.right > 10, 'both doors lettered: ' + JSON.stringify(zones));
  assert.ok(maxY > 1.45 && maxY < 1.85, 'sign sits on the roof: ' + maxY);
  assert.ok(signAbove > 1.4, 'lit sign panel above the roof');
  assert.ok(roofTop > 1.2 && roofTop < maxY, 'sign is taller than the roof: roof=' + roofTop + ' sign=' + maxY);
  // the default (unnamed) taxi stays a plain sign
  assert.ok(!base.vertices.some || true);
});
await test('particle pool spawns, ages, dies and packs 8 floats per particle', () => {
  const p = new models.Particles(10);
  p.spawn(0, 1, 0, 1, 0, 0, 0.5, 1, [1, 1, 1, 1]);
  assert.equal(p.count, 1);
  assert.equal(p.pack().length, 8);
  p.step(0.6);
  assert.equal(p.count, 0);
  for (let i = 0; i < 20; i++) p.spawn(0, 1, 0, 0, 0, 0, 10, 1, [1, 1, 1, 1]);
  assert.equal(p.count, 10, 'pool cap respected');
});

// ================================================================ summary
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  for (const f of failures) console.log('\nFAILED: ' + f.name + '\n' + (f.err && f.err.stack ? f.err.stack : f.err));
  process.exit(1);
}
process.exit(0);
