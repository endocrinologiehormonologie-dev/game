// Sahra City Driver — time-trial rules, lanterns and free-roam scoring (pure).

import { dist } from '../core/math.js';

export function createTrialState(layout) {
  return {
    checkpoints: layout.checkpoints,
    cpIndex: 0,
    lapTime: 0,
    lapRunning: false,
    lapCount: 0,
    lastLap: null,
    best: null,
    started: false,
    prevX: null, prevZ: null,
  };
}

export function startTrial(state) {
  state.cpIndex = 0;
  state.lapTime = 0;
  state.lapRunning = true;
  state.started = true;
  state.lapCount = 0;
  state.lastLap = null;
  state.prevX = null; state.prevZ = null;
}

/**
 * True if the car crossed the gate plane from behind to ahead in its intended
 * direction during the last step. `prev` is the previous car position
 * ({x,z}); when omitted the current position is used as both samples.
 */
export function passingGate(cp, car, prev) {
  const dx = car.x - cp.x, dz = car.z - cp.z;
  const prevX = prev ? prev.x : car.x, prevZ = prev ? prev.z : car.z;
  // lateral offset across the gate opening (perpendicular to travel direction)
  const lateral = cp.axis === 'z' ? Math.abs(dx) : Math.abs(dz);
  if (lateral > cp.passWidth) return false;
  let along, alongPrev, dir;
  if (cp.axis === 'z') { along = dz; alongPrev = prevZ - cp.z; dir = cp.travel.z; }
  else { along = dx; alongPrev = prevX - cp.x; dir = cp.travel.x; }
  // signed distance ahead of the gate plane: negative = before, positive = after
  const a0 = alongPrev * dir, a1 = along * dir;
  return a0 < 0 && a1 >= 0 && Math.abs(along) < cp.passWidth + 4;
}

/**
 * Advance the time trial. Returns an event list:
 *   { type:'checkpoint', index }  { type:'lap', time, isBest, lap }
 */
export function updateTrial(state, car, dt) {
  const events = [];
  if (!state.lapRunning) return events;
  state.lapTime += dt;
  const prev = state.prevX === null ? null : { x: state.prevX, z: state.prevZ };
  state.prevX = car.x; state.prevZ = car.z;
  for (let guard = 0; guard < 3; guard++) {
    const cp = state.checkpoints[state.cpIndex];
    if (!cp) break;
    const near = dist(car.x, car.z, cp.x, cp.z) < cp.radius;
    if (near && passingGate(cp, car, prev)) {
      state.cpIndex++;
      if (state.cpIndex >= state.checkpoints.length) {
        const time = state.lapTime;
        state.lapCount++;
        state.lastLap = time;
        const isBest = state.best === null || time < state.best;
        if (isBest) state.best = time;
        state.cpIndex = 0;
        state.lapTime = 0;
        events.push({ type: 'lap', time, isBest, lap: state.lapCount });
      } else {
        events.push({ type: 'checkpoint', index: state.cpIndex, total: state.checkpoints.length });
      }
    } else break;
  }
  return events;
}

/** Checkpoint arrow angle (radians, clockwise from up = "straight ahead") for the HUD. */
export function checkpointBearing(cp, car) {
  const dx = cp.x - car.x, dz = cp.z - car.z;
  const worldBearing = Math.atan2(dx, -dz);
  let rel = worldBearing - car.h;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  return rel;
}

export function distanceToCheckpoint(cp, car) {
  return dist(cp.x, cp.z, car.x, car.z);
}

// ---------------------------------------------------------------- lanterns
export function createLanternState(layout, collectedIds = []) {
  const collected = new Set(collectedIds);
  return {
    spots: layout.lanterns.map((s) => ({ ...s })),
    collected,
    total: layout.lanterns.length,
    found: layout.lanterns.filter((s) => collected.has(s.id)).length,
  };
}

export function updateLanterns(state, car, dt) {
  void dt;
  const events = [];
  for (const s of state.spots) {
    if (state.collected.has(s.id)) continue;
    if (dist(car.x, car.z, s.x, s.z) < 7.5) {
      state.collected.add(s.id);
      state.found++;
      events.push({ type: 'lantern', id: s.id, found: state.found, total: state.total });
      if (state.found === state.total) events.push({ type: 'lanternsComplete' });
    }
  }
  return events;
}

// ---------------------------------------------------------------- wrong way
export function wrongWay(cp, car) {
  // moving away from the checkpoint at speed for a while is handled by caller;
  // here: heading dot product with the direction to the checkpoint.
  const dx = cp.x - car.x, dz = cp.z - car.z;
  const d = Math.hypot(dx, dz) || 1;
  const v = car.speed || 0;
  if (v < 6) return false;
  const dot = (car.vx * dx + car.vz * dz) / (v * d);
  return dot < -0.55;
}
