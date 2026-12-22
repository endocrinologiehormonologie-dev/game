// Sahra City Driver — ambient traffic on closed road loops (pure simulation).
// Cars follow the right-hand lane of each loop, obey the traffic lights at the
// intersections they cross (stop on red, clear the box, right-turn on red after
// a full stop), slow down when the player or another car is close ahead, use
// their indicators before a corner, and take real damage in crashes.

import { headingVec, clamp } from '../core/math.js';
import { nextSignal, approachSpeed, canEnterJunction, SIGNAL } from './signals.js';
import { initDamage, applyDamage, crashDamage, DAMAGE } from './damage.js';

export function createTraffic(lanes, seedRng, opts = {}) {
  const cars = [];
  let meshIdx = 0;
  const PALETTES = [
    [0.80, 0.80, 0.78], [0.62, 0.64, 0.66], [0.22, 0.30, 0.48], [0.55, 0.21, 0.15],
    [0.30, 0.44, 0.32], [0.85, 0.70, 0.34], [0.25, 0.25, 0.28], [0.70, 0.63, 0.52],
  ];
  lanes.forEach((lane, li) => {
    // precompute segment lengths + total loop length
    const pts = lane.pts;
    const segs = [];
    let total = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      segs.push({ a, b, len, cum: total });
      total += len;
    }
    // number of cars proportional to loop size
    const count = li === 0 ? 12 : li === 1 ? 7 : li === 2 ? 8 : li === 3 ? 10 : (lane.count || 6);
    for (let k = 0; k < count; k++) {
      const s = (k / count) * total + (seedRng() - 0.5) * 18;
      const car = {
        lane: li, segs, total, s: ((s % total) + total) % total,
        speed: 7 + seedRng() * 4, targetSpeed: lane.speed * (0.7 + seedRng() * 0.45),
        x: 0, z: 0, h: 0, vx: 0, vz: 0,
        color: PALETTES[meshIdx % PALETTES.length],
        meshIdx: meshIdx++ % 8,
        horn: 0, stopped: 0,
        blinker: 0,             // 0 none, +1 right indicator (all loop corners are right turns)
        signal: null,           // last signal state seen (colour + remaining)
        segIdx: 0, toCorner: total,
        health: DAMAGE.maxHealth, damage: 0, wrecked: false,
        crash: 0,
      };
      initDamage(car);
      cars.push(car);
    }
  });
  const state = {
    cars, meshes: 8,
    layout: opts.layout || null,        // world layout (streets) — enables traffic lights
    signals: opts.signals || null,      // signal clock — enables traffic lights
    wrecks: 0,
  };
  for (const c of cars) placeOnLane(c);
  return state;
}

function placeOnLane(c) {
  const s = c.s;
  let seg = c.segs[c.segs.length - 1];
  for (let i = 0; i < c.segs.length; i++) {
    if (s >= c.segs[i].cum && s < c.segs[i].cum + c.segs[i].len) { seg = c.segs[i]; c.segIdx = i; break; }
  }
  const t = seg.len > 0 ? (s - seg.cum) / seg.len : 0;
  c.x = seg.a[0] + (seg.b[0] - seg.a[0]) * t;
  c.z = seg.a[1] + (seg.b[1] - seg.a[1]) * t;
  c.toCorner = seg.len * (1 - t);
  const dx = seg.b[0] - seg.a[0], dz = seg.b[1] - seg.a[1];
  c.h = Math.atan2(dx, -dz);
  return c;
}

/**
 * Advance traffic by dt. Returns events:
 *   {type:'horn', x, z}           blocked by the player / another car
 *   {type:'bump', x, z, rel, player, other}  car ↔ player contact (player/other = damage dealt)
 *   {type:'wreck', x, z, car}     a traffic car was wrecked
 */
export function stepTraffic(state, playerCar, dt) {
  const events = [];
  const cars = state.cars;
  const L = state.layout, signals = state.signals;

  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    if (c.wrecked) { c.speed = 0; c.vx = 0; c.vz = 0; c.blinker = (Math.floor(state.t || 0) % 2) ? 1 : -1; continue; }
    const fwd = headingVec(c.h);
    // Look ahead: is the player or another car blocking the lane?
    let target = c.targetSpeed;
    const checkObstacle = (ox, oz, radius) => {
      const rx = ox - c.x, rz = oz - c.z;
      const along = rx * fwd.x + rz * fwd.z;
      const lat = Math.abs(-rx * fwd.z + rz * fwd.x);
      if (along > 0 && along < 14 + c.speed * 0.8 && lat < radius + 1.6) {
        return true;
      }
      return false;
    };
    let blocked = false;
    if (playerCar) {
      if (checkObstacle(playerCar.x, playerCar.z, 2.2)) blocked = true;
      // a wrecked / stopped player car is an obstacle too (not a reason to honk)
    }
    if (!blocked) {
      for (let j = 0; j < cars.length; j++) {
        if (j === i) continue;
        const o = cars[j];
        // only cars on the same lane matter (roughly)
        if (o.lane !== c.lane) {
          if (Math.abs(o.x - c.x) > 40 || Math.abs(o.z - c.z) > 40) continue;
        }
        if (checkObstacle(o.x, o.z, 2.1)) { blocked = true; break; }
      }
    }

    // ---- traffic lights: stop at red / amber, go on green, creep inside the box
    let sig = null, sigHold = false;
    if (L && signals) {
      sig = nextSignal(L, signals, c.x, c.z, c.h, 64);
      if (sig) {
        c.signal = { i: sig.i, j: sig.j, color: sig.color, remaining: sig.remaining };
        // indicator: right blinker before a corner (all lane corners turn right)
        c.blinker = c.toCorner < 26 ? 1 : 0;
        const dist = sig.along - sig.stopAt;
        if (dist > -2 && dist < 46) {
          target = Math.min(target, approachSpeed(L, signals, { x: c.x, z: c.z, h: c.h, speed: c.speed, blinker: c.blinker }, target));
          const decision = canEnterJunction(L, signals, { x: c.x, z: c.z, h: c.h, speed: c.speed, blinker: c.blinker }, []);
          if (!decision.go && dist > -SIGNAL.boxHalf) {
            // hold the stop line: exact positional clamp once creeping close
            if (dist < 1.9) { sigHold = true; }
          }
        }
      } else {
        c.signal = null;
        c.blinker = 0;
      }
    }

    if (sigHold) {
      target = 0;
      // pin the car just before the stop line so it never creeps over on red
      c.speed = 0;
    } else if (blocked) {
      target = 0;
      if (c.speed < 0.5) {
        c.stopped += dt;
        // do not honk at a red light queue — only at real blockers
        const atRed = sig && sig.color !== 'green' && sig.along - sig.stopAt < 30;
        if (!atRed && c.stopped > 1.6 && c.horn <= 0) {
          c.horn = 2.2;
          events.push({ type: 'horn', x: c.x, z: c.z });
        }
      }
    } else {
      c.stopped = 0;
    }

    // accelerate / brake smoothly toward the target speed
    const rate = target > c.speed ? 3.2 : 9.0;
    c.speed += clamp(target - c.speed, -rate * dt, rate * dt);
    c.speed = Math.max(0, c.speed);
    if (c.horn > 0) c.horn -= dt;

    // integrate along the lane by arc-length, but keep the world position the
    // authority for lateral displacement (the player can shove a car sideways)
    const ds = c.speed * dt;
    c.s = (c.s + ds) % c.total;
    if (c.s < 0) c.s += c.total;

    const px = c.x, pz = c.z;
    placeOnLane(c);
    const nx = c.x, nz = c.z;               // nominal lane position
    // blend: follow the lane, spring back toward it when displaced
    const kFollow = 1 - Math.exp(-14 * dt);
    const kHome = 1 - Math.exp(-1.4 * dt);
    c.x = nx * kFollow + (px + (c.offX || 0)) * (1 - kFollow);
    c.z = nz * kFollow + (pz + (c.offZ || 0)) * (1 - kFollow);
    // pull displacement home slowly
    c.offX = (c.offX || 0) * (1 - kHome) + (c.x - nx) * 0.0;
    c.offZ = (c.offZ || 0) * (1 - kHome) + (c.z - nz) * 0.0;
    // keep the lane offset subtle: never more than 1.5 m from the lane
    const devx = c.x - nx, devz = c.z - nz;
    const dev = Math.hypot(devx, devz);
    if (dev > 1.5) {
      const pull = (dev - 1.5) / dev * (1 - Math.exp(-6 * dt));
      c.offX = (c.offX || 0) - devx * pull;
      c.offZ = (c.offZ || 0) - devz * pull;
      c.x -= devx * pull; c.z -= devz * pull;
    }
    // smooth the heading at corners (exponential approach, no popping)
    if (c.lastH !== undefined) {
      let dh = c.h - c.lastH;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      const k = 1 - Math.exp(-7 * dt);
      c.h = c.lastH + dh * k;
    }
    c.lastH = c.h;
    const fwd2 = headingVec(c.h);
    c.vx = fwd2.x * c.speed; c.vz = fwd2.z * c.speed;
  }
  state.t = (state.t || 0) + dt;

  // traffic ↔ player collision (soft circle push + real damage from the closing speed)
  const ev2 = events;
  if (playerCar) {
    for (const c of cars) {
      if (c.wrecked) continue;
      const dx = playerCar.x - c.x, dz = playerCar.z - c.z;
      const d = Math.hypot(dx, dz);
      const minD = 3.3;
      if (d < minD) {
        // exact overlap (d==0) gets a deterministic push along +X
        const nx = d > 0.01 ? dx / d : 1, nz = d > 0.01 ? dz / d : 0;
        const push = minD - d;
        playerCar.x += nx * push * 0.75; playerCar.z += nz * push * 0.75;
        c.x -= nx * push * 0.25; c.z -= nz * push * 0.25;
        // closing speed along the contact normal (positive = coming together)
        const pvx = playerCar.vx || 0, pvz = playerCar.vz || 0;
        const rel = Math.max(0, (pvx - (c.vx || 0)) * nx + (pvz - (c.vz || 0)) * nz);
        playerCar.vx = playerCar.vx * 0.55 + nx * 3.5;
        playerCar.vz = playerCar.vz * 0.55 + nz * 3.5;
        c.speed *= 0.5;
        playerCar.impact = Math.max(playerCar.impact || 0, 2 + rel * 0.35);
        if (rel > 3.2) {
          const dmgPlayer = applyDamage(playerCar, crashDamage(rel));
          const dmgOther = applyDamage(c, crashDamage(rel));
          if (dmgPlayer > 0) playerCar.crash = (playerCar.crash || 0) + dmgPlayer;
          if (dmgOther > 0) c.crash = (c.crash || 0) + dmgOther;
          ev2.push({ type: 'bump', x: (playerCar.x + c.x) / 2, z: (playerCar.z + c.z) / 2, rel, player: dmgPlayer, other: dmgOther });
          if (c.wrecked) { state.wrecks = (state.wrecks || 0) + 1; ev2.push({ type: 'wreck', x: c.x, z: c.z, car: c }); }
        } else {
          ev2.push({ type: 'bump', x: (playerCar.x + c.x) / 2, z: (playerCar.z + c.z) / 2, rel, player: 0, other: 0 });
        }
      }
    }
  }
  return events;
}
