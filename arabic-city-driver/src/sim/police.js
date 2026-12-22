// Sahra City Driver — police patrols, wanted level and the justice system
// (pure simulation, deterministic).
//
// Patrol units drive the street grid like real traffic: right-hand lane,
// indicators before corners, stopping at red lights, braking behind slower
// cars. When the player commits an offence (running a red light, driving on
// the wrong side, ramming traffic, hitting a pedestrian) the wanted level
// rises; units within radio range switch to chase mode — siren on, lights
// flashing, traffic lights and lane discipline ignored — and try to box the
// player in. If they hold the player at a standstill long enough the player is
// BUSTED, the wanted level clears and the units go back on patrol.

import { clamp, wrapAngle, headingVec, rightVec } from '../core/math.js';
import { findRoute, nearestIntersection } from '../world/layout.js';
import { nextSignal, approachSpeed, canEnterJunction, SIGNAL } from './signals.js';
import { initDamage, applyDamage, crashDamage, DAMAGE } from './damage.js';

export const POLICE = {
  patrolSpeed: 9.5,
  chaseSpeed: 23,
  maxUnits: 4,
  startUnits: 2,
  sirenRange: 260,       // units within this distance react to the wanted level
  bustDist: 4.2,         // hold the player inside this radius…
  bustTime: 1.6,         // …for this long at a standstill → BUSTED
  laneOffset: 3.4,       // same lane offset as the ambient traffic
  colliderR: 1.55,       // circle used against static colliders
  turnRate: 2.1,         // rad/s at low speed
  wpRadius: 5.5,         // waypoint switch distance
  spawnMinDist: 70,      // new patrol units appear at least this far from the player
};

export const CRIME = {
  redLight: 1,
  wrongSide: 1,
  hitCar: 1,
  hitPedInjured: 2,
  hitPedKilled: 4,
  speeding: 1,
};

const LEVEL_HEAT = [0, 1, 3, 6, 10, 16];   // heat needed for 1..5 stars

/** Justice state: wanted level, heat and the time since the last offence. */
export function createJustice() {
  return { level: 0, heat: 0, quiet: 0, crimes: [], total: 0 };
}

/** Record an offence. Returns the new wanted level. */
export function reportCrime(justice, kind, x, z, t = 0) {
  const pts = CRIME[kind] || 1;
  justice.heat += pts;
  justice.quiet = 0;
  justice.total++;
  justice.crimes.push({ kind, x, z, t });
  if (justice.crimes.length > 24) justice.crimes.shift();
  let lvl = 0;
  for (let i = 1; i <= 5; i++) if (justice.heat >= LEVEL_HEAT[i]) lvl = i;
  justice.level = lvl;
  return lvl;
}

/** Heat cools down while the player behaves. Returns the level after decay. */
export function decayJustice(justice, dt) {
  justice.quiet += dt;
  if (justice.quiet > 20 && justice.heat > 0) {
    justice.heat = Math.max(0, justice.heat - 0.12 * dt);
  }
  let lvl = 0;
  for (let i = 1; i <= 5; i++) if (justice.heat >= LEVEL_HEAT[i]) lvl = i;
  justice.level = lvl;
  return lvl;
}

export function clearWanted(justice) {
  justice.heat = 0; justice.level = 0; justice.quiet = 0;
  return justice;
}

// ---------------------------------------------------------------- lane paths
/**
 * Build a right-lane waypoint path for a sequence of road-graph nodes.
 * Each leg runs parallel to the street, offset to the right of travel; at a
 * corner a blend point sits in the middle of the junction.
 * Returns [{x, z, corner:boolean}].
 */
export function buildLanePath(L, nodes, offset = POLICE.laneOffset) {
  const out = [];
  if (!nodes || nodes.length < 2) return out;
  const W = L.ROAD / 2;
  for (let k = 0; k < nodes.length - 1; k++) {
    const a = nodes[k], b = nodes[k + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len;
    const rx = -uz, rz = ux;                    // right of travel
    const lead = k > 0 ? W + 0.4 : 4;           // junction box is cleared before the lane point
    const back = k < nodes.length - 2 ? W + 0.4 : 4;
    out.push({ x: a.x + ux * lead + rx * offset, z: a.z + uz * lead + rz * offset, corner: false });
    out.push({ x: b.x - ux * back + rx * offset, z: b.z - uz * back + rz * offset, corner: k < nodes.length - 2 });
  }
  return out;
}

const NODE = (L, i, j) => L.roads.nodes[i * (L.GRID + 1) + j];

/** Deterministic pseudo-random route from one junction to another (A*, avoids closed roads). */
export function routeBetween(L, from, to) {
  const N = L.GRID + 1;
  const start = from.i * N + from.j, goal = to.i * N + to.j;
  if (start === goal) {
    // trivial: loop around the block
    const nb = L.roads.nodes.filter((n) => Math.abs(n.i - from.i) + Math.abs(n.j - from.j) === 1);
    return nb.length ? [L.roads.nodes[start], nb[0], L.roads.nodes[start]] : null;
  }
  return findRoute(L, start, goal);
}

// ---------------------------------------------------------------- units
export function createPolice(L, world, seedRng, opts = {}) {
  const units = [];
  const n = opts.count === undefined ? POLICE.startUnits : opts.count;
  for (let k = 0; k < n; k++) {
    const u = makeUnit(L, seedRng, k);
    if (u) units.push(u);
  }
  return { units, justice: createJustice(), layout: L, world, rng: seedRng, t: 0, signals: opts.signals || null, others: [] };
}

function makeUnit(L, rng, idx) {
  const N = L.GRID + 1;
  const i0 = Math.floor(rng() * N), j0 = Math.floor(rng() * N);
  const start = { i: i0, j: j0 };
  const dest = { i: Math.floor(rng() * N), j: Math.floor(rng() * N) };
  const route = routeBetween(L, start, dest) || [NODE(L, i0, j0), NODE(L, (i0 + 1) % N, j0)];
  const path = buildLanePath(L, route);
  const first = path[0] || { x: NODE(L, i0, j0).x, z: NODE(L, i0, j0).z };
  const second = path[1] || first;
  const u = {
    id: idx, x: first.x, z: first.z,
    h: Math.atan2(second.x - first.x, -(second.z - first.z)),
    speed: 0, vx: 0, vz: 0, targetSpeed: POLICE.patrolSpeed * (0.85 + rng() * 0.3),
    mode: 'patrol',               // patrol | chase | idle
    path, wp: 1, dest, route,
    blinker: 0, siren: 0,         // siren seconds on (for audio); flash phase from time
    stuck: 0, bustTimer: 0,
    yaw: 0, checkpointTimer: 0,
    damagedTimer: 0,
  };
  initDamage(u);
  return u;
}

/** Plan a fresh patrol destination for a unit. */
function replanRoute(L, u, rng, avoid) {
  const N = L.GRID + 1;
  const near = nearestIntersection(L, u.x, u.z);
  const start = { i: near.i, j: near.j };
  let dest = start;
  for (let tries = 0; tries < 8; tries++) {
    dest = { i: Math.floor(rng() * N), j: Math.floor(rng() * N) };
    const man = Math.abs(dest.i - start.i) + Math.abs(dest.j - start.j);
    if (man >= 2) break;
  }
  void avoid;
  const rt = routeBetween(L, start, dest) || [NODE(L, start.i, start.j), NODE(L, dest.i, dest.j)];
  const path = buildLanePath(L, rt);
  if (path.length < 2) return false;
  u.route = rt; u.path = path; u.wp = 1; u.dest = dest;
  return true;
}

/** Add a patrol unit near a point (used when the wanted level rises). */
export function spawnUnitNear(state, x, z, minDist = POLICE.spawnMinDist) {
  const L = state.layout;
  if (!L || state.units.length >= POLICE.maxUnits) return null;
  const near = nearestIntersection(L, x, z);
  const N = L.GRID + 1;
  let best = null, bestD = -1;
  for (let tries = 0; tries < 24; tries++) {
    const i = Math.floor(state.rng() * N), j = Math.floor(state.rng() * N);
    const n = NODE(L, i, j);
    const d = Math.hypot(n.x - x, n.z - z);
    if (d >= minDist && d < 320 && d > bestD) { bestD = d; best = { i, j }; }
  }
  if (!best) best = { i: near.i, j: near.j };
  const u = makeUnit(L, state.rng, state.units.length + Math.floor(state.rng() * 1000));
  // place it at the chosen junction, heading to the next one
  const n0 = NODE(L, best.i, best.j);
  const nb = L.roads.nodes.filter((n) => Math.abs(n.i - best.i) + Math.abs(n.j - best.j) === 1);
  if (nb.length) {
    const n1 = nb[Math.floor(state.rng() * nb.length)];
    const rt = routeBetween(L, best, { i: Math.floor(state.rng() * N), j: Math.floor(state.rng() * N) }) || [n0, n1];
    const path = buildLanePath(L, rt);
    if (path.length >= 2) {
      u.path = path; u.wp = 1; u.route = rt;
      u.x = path[0].x; u.z = path[0].z;
      u.h = Math.atan2(path[1].x - path[0].x, -(path[1].z - path[0].z));
      u.speed = 6;
      u.dest = { i: Math.floor(state.rng() * N), j: Math.floor(state.rng() * N) };
    }
  }
  state.units.push(u);
  return u;
}

/** Distance from point p to the line segment a→b with the closest parameter. */
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return { d: Math.hypot(px - (ax + dx * t), pz - (az + dz * t)), t };
}

/** True when a straight line from (ax,az) to (bx,bz) is clear of static colliders. */
function lineClear(world, ax, az, bx, bz) {
  if (!world || !world.hash) return true;
  const steps = 6;
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    const near = world.hash.query(x, z, 1.2);
    for (const c of near) {
      if (Math.abs(x - c.x) < c.hw + 0.6 && Math.abs(z - c.z) < c.hd + 0.6) return false;
    }
  }
  return true;
}

/**
 * Advance all police units, the wanted system and the player interactions.
 * Returns events:
 *   {type:'siren', unit}               a unit switched its siren on
 *   {type:'busted', unit}              the player was boxed in
 *   {type:'wanted', level}             level changed
 *   {type:'bump', x, z, rel, player, other}  police ↔ player contact
 */
export function stepPolice(state, playerCar, dt) {
  const events = [];
  const L = state.layout, world = state.world;
  state.t += dt;
  const justice = state.justice;
  const prevLevel = justice.level;
  decayJustice(justice, dt);
  if (justice.level !== prevLevel) events.push({ type: 'wanted', level: justice.level });

  // radio: any unit within range reacts to the wanted level
  let chasing = 0;
  for (const u of state.units) {
    if (u.wrecked) continue;
    if (u.mode === 'chase') chasing++;
  }
  if (justice.level > 0 && chasing === 0 && !playerCar.wrecked) {
    // activate the nearest unit; spawn one nearby if every unit is far away
    let nearest = null, nd = Infinity;
    for (const u of state.units) {
      if (u.wrecked) continue;
      const d = Math.hypot(u.x - playerCar.x, u.z - playerCar.z);
      if (d < nd) { nd = d; nearest = u; }
    }
    if (nearest && nd < POLICE.sirenRange) {
      nearest.mode = 'chase';
      nearest.siren = 0.02;
      events.push({ type: 'siren', unit: nearest });
    } else {
      const nu = spawnUnitNear(state, playerCar.x, playerCar.z, Math.min(140, POLICE.spawnMinDist));
      if (nu) {
        nu.mode = 'chase'; nu.siren = 0.02;
        events.push({ type: 'siren', unit: nu });
      }
    }
  }
  if (justice.level >= 3 && state.units.filter((u) => u.mode === 'chase' && !u.wrecked).length < 2) {
    if (state.units.length < POLICE.maxUnits) {
      const nu = spawnUnitNear(state, playerCar.x, playerCar.z, 110);
      if (nu) { nu.mode = 'chase'; nu.siren = 0.01; events.push({ type: 'siren', unit: nu }); }
    }
  }

  for (let k = 0; k < state.units.length; k++) {
    const u = state.units[k];
    if (u.wrecked) { u.speed = 0; u.vx = 0; u.vz = 0; u.siren = 0; continue; }
    u.crash = 0;

    // ---- decide the drive target and the desired speed
    let targetX, targetZ, desired;
    const dxp = playerCar.x - u.x, dzp = playerCar.z - u.z;
    const distP = Math.hypot(dxp, dzp);
    const wantChase = justice.level > 0 && !playerCar.wrecked && (u.mode === 'chase' || distP < POLICE.sirenRange);
    if (wantChase) {
      if (u.mode !== 'chase') { u.mode = 'chase'; u.siren = 0.02; events.push({ type: 'siren', unit: u }); }
    } else if (u.mode === 'chase') {
      u.mode = 'patrol'; u.siren = 0; u.stuck = 0;
      u.dest = nearestIntersection(L, u.x, u.z);
      replanRoute(L, u, state.rng);
    }
    const wp = u.path[Math.min(u.wp, u.path.length - 1)] || { x: u.x, z: u.z };
    const dWp = Math.hypot(wp.x - u.x, wp.z - u.z);

    if (u.mode === 'chase') {
      u.siren = 0.05;
      // direct pursuit when the player is close and visible; else follow the street route
      const direct = distP < 26 && lineClear(world, u.x, u.z, playerCar.x, playerCar.z);
      if (direct) {
        targetX = playerCar.x; targetZ = playerCar.z;
        desired = clamp(4 + distP * 0.9, 5, POLICE.chaseSpeed);
      } else {
        // route to the player's nearest junction, refreshed periodically
        u.checkpointTimer -= dt;
        if (u.checkpointTimer <= 0 || u.wp >= u.path.length) {
          u.checkpointTimer = 1.6;
          const pn = nearestIntersection(L, playerCar.x, playerCar.z);
          const un = nearestIntersection(L, u.x, u.z);
          const rt = routeBetween(L, un, pn);
          if (rt && rt.length >= 2) {
            const path = buildLanePath(L, rt);
            if (path.length >= 2) { u.path = path; u.wp = 1; }
          }
        }
        const w2 = u.path[Math.min(u.wp, u.path.length - 1)];
        targetX = w2.x; targetZ = w2.z;
        desired = POLICE.chaseSpeed * (0.8 + Math.min(0.2, justice.level * 0.04));
      }
    } else {
      // patrol: follow the lane waypoints, new destination on arrival
      if (u.wp >= u.path.length || dWp < POLICE.wpRadius) {
        if (u.wp + 1 >= u.path.length) {
          if (!replanRoute(L, u, state.rng)) { u.wp = 0; }
        } else {
          u.wp++;
        }
      }
      const w2 = u.path[Math.min(u.wp, u.path.length - 1)];
      targetX = w2.x; targetZ = w2.z;
      desired = u.targetSpeed;
      // keep an eye on the lights: patrol units stop at red, amber when they can
      // (the precise hold is applied below in the shared signal block)
    }

    // ---- steering toward the target
    const dx = targetX - u.x, dz = targetZ - u.z;
    const desiredH = Math.atan2(dx, -dz);
    const ang = wrapAngle(desiredH - u.h);
    const turn = clamp(ang, -POLICE.turnRate * dt, POLICE.turnRate * dt);
    u.yaw = ang;
    // slow down for hard corners (patrol only — chase cars drift through)
    if (u.mode === 'patrol' && Math.abs(ang) > 0.6) desired *= 0.45;
    // police do NOT have to follow signals while chasing
    let sigHold = false;
    if (u.mode === 'patrol' && state.signals) {
      const s = nextSignal(L, state.signals, u.x, u.z, u.h, 58);
      if (s) {
        const dist = s.along - s.stopAt;
        if (dist > -2 && dist < 42) {
          desired = Math.min(desired, approachSpeed(L, state.signals, { x: u.x, z: u.z, h: u.h, speed: u.speed, blinker: 0 }, desired));
          const dec = canEnterJunction(L, state.signals, { x: u.x, z: u.z, h: u.h, speed: u.speed, blinker: 0 }, state.units);
          if (!dec.go && dist > -SIGNAL.boxHalf && dist < 1.9) sigHold = true;
        }
      }
    }
    if (sigHold) { desired = 0; u.speed = 0; }

    // ---- brake behind slower vehicles when patrolling; chase cars push through
    if (u.mode === 'patrol' && desired > 0.2) {
      const f = headingVec(u.h);
      for (const o of state.others || []) {
        if (!o || o.wrecked) continue;
        const rx = o.x - u.x, rz = o.z - u.z;
        const along = rx * f.x + rz * f.z;
        const lat = Math.abs(-rx * f.z + rz * f.x);
        if (along > 0 && along < 12 + u.speed * 0.6 && lat < 2.6) {
          desired = Math.min(desired, Math.max(0, (along - 7.5) * 0.9));
        }
      }
    }

    // ---- speed + kinematics
    const accel = u.mode === 'chase' ? 9.5 : 4.5, brake = u.mode === 'chase' ? 16 : 9;
    u.speed += clamp(desired - u.speed, -brake * dt, accel * dt);
    u.speed = Math.max(0, u.speed);
    u.h = wrapAngle(u.h + turn);
    const f2 = headingVec(u.h);
    // grip: velocity follows heading quickly (arcade)
    u.vx = f2.x * u.speed; u.vz = f2.z * u.speed;
    u.x += u.vx * dt; u.z += u.vz * dt;
    u.blinker = u.mode === 'patrol' && Math.abs(ang) > 0.5 ? 1 : 0;

    // ---- static colliders: circle vs AABB, same resolution as the player
    if (world && world.hash) {
      const R = POLICE.colliderR;
      const near = world.hash.query(u.x, u.z, R + 1);
      for (const c of near) {
        const ddx = u.x - c.x, ddz = u.z - c.z;
        if (Math.abs(ddx) > c.hw + R || Math.abs(ddz) > c.hd + R) continue;
        const px = c.hw + R - Math.abs(ddx), pz = c.hd + R - Math.abs(ddz);
        if (px < pz) u.x = c.x + (ddx >= 0 ? 1 : -1) * (c.hw + R);
        else u.z = c.z + (ddz >= 0 ? 1 : -1) * (c.hd + R);
        u.speed *= 0.75;
      }
    }

    // ---- unstick: a patrol car blocked for a while simply re-routes
    if (u.speed < 0.4 && desired > 1.5) u.stuck += dt; else u.stuck = 0;
    if (u.stuck > 4.5) {
      u.stuck = 0;
      if (u.mode === 'patrol') replanRoute(L, u, state.rng);
    }
    u.siren = u.mode === 'chase' ? 0.05 : Math.max(0, u.siren - dt);

    // ---- soft push against traffic cars (so patrol units do not phase through)
    if (state.others) {
      for (const o of state.others) {
        if (!o) continue;
        const ddx = o.x - u.x, ddz = o.z - u.z;
        const d = Math.hypot(ddx, ddz);
        const minD = 3.1;
        if (d < minD && d > 0.01) {
          const push = minD - d;
          // the heavier police car shoves the smaller vehicle mostly
          const isPlayer = o === playerCar;
          const k = isPlayer ? 0.6 : 0.85;
          if (isPlayer) {
            // handled below with damage; only separate laterally here
          } else {
            o.x += (ddx / d) * push * k; o.z += (ddz / d) * push * k;
            o.speed *= 0.8;
          }
          u.x -= (ddx / d) * push * (isPlayer ? 0.25 : 0.15);
          u.z -= (ddz / d) * push * (isPlayer ? 0.25 : 0.15);
          u.speed *= 0.92;
        }
      }
    }
  }

  // ---- police ↔ player contact: damage + the BUSTED check
  if (playerCar && !playerCar.wrecked) {
    let touching = false;
    for (const u of state.units) {
      if (u.wrecked) continue;
      const dx = playerCar.x - u.x, dz = playerCar.z - u.z;
      const d = Math.hypot(dx, dz);
      const minD = 3.4;
      if (d >= minD) continue;
      touching = true;
      const nx = d > 0.01 ? dx / d : 1, nz = d > 0.01 ? dz / d : 0;
      const push = minD - d;
      playerCar.x += nx * push * 0.7; playerCar.z += nz * push * 0.7;
      u.x -= nx * push * 0.3; u.z -= nz * push * 0.3;
      const rel = Math.max(0, ((playerCar.vx || 0) - u.vx) * nx + ((playerCar.vz || 0) - u.vz) * nz);
      if (rel > 2.5) {
        const dmgP = applyDamage(playerCar, crashDamage(rel) * 0.8);
        const dmgU = applyDamage(u, crashDamage(rel) * 0.7);
        playerCar.vx = playerCar.vx * 0.6 + nx * 3; playerCar.vz = playerCar.vz * 0.6 + nz * 3;
        u.speed *= 0.6;
        if (dmgP > 0) playerCar.crash = (playerCar.crash || 0) + dmgP;
        events.push({ type: 'bump', x: (playerCar.x + u.x) / 2, z: (playerCar.z + u.z) / 2, rel, player: dmgP, other: dmgU });
        if (u.wrecked) { u.siren = 0; u.mode = 'idle'; }
      }
    }
    const standstill = touching && Math.abs(playerCar.speed || 0) < 1.5 && justice.level > 0;
    for (const u of state.units) {
      if (u.mode !== 'chase') { u.bustTimer = 0; continue; }
      if (standstill) {
        u.bustTimer += dt;
        if (u.bustTimer > POLICE.bustTime) {
          u.bustTimer = 0;
          clearWanted(justice);
          for (const o of state.units) { o.bustTimer = 0; if (o.mode === 'chase') { o.mode = 'patrol'; o.siren = 0; } }
          events.push({ type: 'busted', unit: u });
          events.push({ type: 'wanted', level: 0 });
          break;
        }
      } else {
        u.bustTimer = Math.max(0, u.bustTimer - dt * 0.5);
      }
    }
  }
  return events;
}
