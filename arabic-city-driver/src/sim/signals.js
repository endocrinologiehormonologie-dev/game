// Sahra City Driver — traffic signals (pure simulation, deterministic).
//
// Every city-grid intersection (streetC(i) × streetC(j), i,j = 0..GRID) runs a
// two-phase signal. North–south traffic (cars on a vertical street) and
// east–west traffic (cars on a horizontal street) take turns, with a yellow
// clearance and an all-red gap between them. The cycle is staggered by (i+j)
// so a driver cruising an avenue meets a green wave instead of a row of reds.
//
//   period = 2*(green + yellow + allRed)
//   c = (t + (i+j)*offset) mod period
//     c < green                         → NS green,  EW red
//     c < green+yellow                  → NS yellow, EW red
//     c < green+yellow+allRed           → all red
//     c < 2*green+yellow+allRed         → EW green,  NS red
//     c < 2*green+2*yellow+allRed       → EW yellow, NS red
//     else                              → all red
//
// Driving rules implemented here (used by traffic, police and the player HUD):
//  · right-hand traffic: cars keep to the right of the road centre line;
//  · a car must stop before the stop line on red, and on yellow when it can
//    still brake comfortably;
//  · right turn on red is allowed only after a full stop (and with the right
//    indicator on, for AI cars);
//  · inside the junction box a car always clears out;
//  · when two axes meet on green, the car already in the box goes first, then
//    the right-hand rule (yield to traffic approaching from your right).

import { clamp, headingVec } from '../core/math.js';

export const SIGNAL = {
  green: 15.0,        // seconds of green per axis
  yellow: 3.0,        // seconds of amber
  allRed: 1.4,        // clearance interval (all red)
  offset: 4.2,        // stagger per grid step (i+j)
  stopMargin: 1.2,    // stop line sits this far before the box edge
  boxHalf: 9.2,       // half-size of the junction box (road half + margin)
  wrongSide: 2.6,     // centre-line offset beyond which a car is on the wrong side
  rightOnRed: true,   // right turn allowed on red after a full stop
  brakeDecel: 4.2,    // comfortable deceleration used to time the stop (m/s²)
  yellowZone: 5.5,    // can still stop comfortably when further than this + 0.35·v
};

/** Length of one full signal cycle in seconds. */
export function cyclePeriod() { return (SIGNAL.green + SIGNAL.yellow + SIGNAL.allRed) * 2; }

/** Signal state for intersection (i, j) at time t (seconds). */
export function signalAt(i, j, t) {
  const P = cyclePeriod();
  const G = SIGNAL.green, Y = SIGNAL.yellow, R = SIGNAL.allRed;
  let c = (t + (i + j) * SIGNAL.offset) % P;
  if (c < 0) c += P;
  if (c < G) return { ns: 'green', ew: 'red', remaining: G - c, phase: 'ns' };
  c -= G;
  if (c < Y) return { ns: 'yellow', ew: 'red', remaining: Y - c, phase: 'ns' };
  c -= Y;
  if (c < R) return { ns: 'red', ew: 'red', remaining: R - c, phase: 'clear' };
  c -= R;
  if (c < G) return { ns: 'red', ew: 'green', remaining: G - c, phase: 'ew' };
  c -= G;
  if (c < Y) return { ns: 'red', ew: 'yellow', remaining: Y - c, phase: 'ew' };
  c -= Y;
  return { ns: 'red', ew: 'red', remaining: Math.max(0.001, R - c), phase: 'clear' };
}

export function createSignals(grid = 9) {
  return { grid, t: 0, period: cyclePeriod() };
}

export function stepSignals(signals, dt) {
  signals.t += dt;
  // keep the clock bounded so precision holds over very long sessions
  if (signals.t > 1e7) signals.t %= signals.period;
  return signals;
}

/** True when heading h is closer to a north–south road than an east–west road. */
export function axisOfHeading(h, f) {
  const v = f || headingVec(h);
  return Math.abs(v.z) >= Math.abs(v.x) ? 'ns' : 'ew';
}

/**
 * Locate the next intersection ahead of a car travelling along a street.
 * Only cars actually on a vertical/horizontal street get a signal (the outer
 * ring road has none). Returns null when no intersection lies within `look` m.
 *   { i, j, cx, cz, axis, along, lateral, side, color, remaining, stopAt, state, inBox }
 * `along` = metres to the intersection centre (negative once past it),
 * `side`  = +1 when the car is on the right (legal) side of the centre line,
 * `stopAt`= distance from the centre at which the stop line sits.
 */
export function nextSignal(L, signals, x, z, h, look = 70) {
  const f = headingVec(h);
  const axis = axisOfHeading(h, f);
  const W = L.ROAD / 2;
  if (axis === 'ns') {
    // nearest vertical street
    let bi = 0, bv = Infinity;
    for (let i = 0; i <= L.GRID; i++) { const d = Math.abs(x - L.streetC(i)); if (d < bv) { bv = d; bi = i; } }
    if (bv > W + 0.5) return null;
    const cx = L.streetC(bi);
    const dir = f.z >= 0 ? 1 : -1;
    let jj = -1, best = Infinity;
    for (let j = 0; j <= L.GRID; j++) {
      const d = (L.streetC(j) - z) * dir;
      if (d > -SIGNAL.boxHalf && d <= look && d < best) { best = d; jj = j; }
    }
    if (jj < 0) return null;
    return signalStop(L, signals, bi, jj, axis, cx, L.streetC(jj), f, x, z);
  }
  let bj = 0, bh = Infinity;
  for (let j = 0; j <= L.GRID; j++) { const d = Math.abs(z - L.streetC(j)); if (d < bh) { bh = d; bj = j; } }
  if (bh > W + 0.5) return null;
  const cz = L.streetC(bj);
  const dir = f.x >= 0 ? 1 : -1;
  let ii = -1, best = Infinity;
  for (let i = 0; i <= L.GRID; i++) {
    const d = (L.streetC(i) - x) * dir;
    if (d > -SIGNAL.boxHalf && d <= look && d < best) { best = d; ii = i; }
  }
  if (ii < 0) return null;
  return signalStop(L, signals, ii, bj, axis, L.streetC(ii), cz, f, x, z);
}

function signalStop(L, signals, i, j, axis, cx, cz, f, x, z) {
  const dx = cx - x, dz = cz - z;
  const along = dx * f.x + dz * f.z;
  const rx = -f.z, rz = f.x;                 // unit right of the travel direction
  const lateral = dx * rx + dz * rz;         // + when the centre is to the right
  const st = signalAt(i, j, signals.t);
  return {
    i, j, cx, cz, axis, along,
    lateral, side: -lateral,                 // right-hand traffic → negative lateral
    color: axis === 'ns' ? st.ns : st.ew,
    remaining: st.remaining, state: st,
    stopAt: L.ROAD / 2 + SIGNAL.stopMargin,
    inBox: Math.abs(along) < SIGNAL.boxHalf && Math.abs(lateral) < SIGNAL.boxHalf,
  };
}

/** True when the car is on the wrong (left) side of its street — against the flow. */
export function isWrongSide(L, x, z, h) {
  const f = headingVec(h);
  const axis = axisOfHeading(h, f);
  let c = 0, best = Infinity;
  if (axis === 'ns') {
    for (let i = 0; i <= L.GRID; i++) { const d = Math.abs(x - L.streetC(i)); if (d < best) { best = d; c = L.streetC(i); } }
  } else {
    for (let j = 0; j <= L.GRID; j++) { const d = Math.abs(z - L.streetC(j)); if (d < best) { best = d; c = L.streetC(j); } }
  }
  if (best > L.ROAD / 2 + 0.5) return false;
  const rx = -f.z, rz = f.x;
  const off = axis === 'ns' ? (x - c) * rx : (z - c) * rz;
  return off < -SIGNAL.wrongSide;
}

/**
 * Decide whether a car may enter the next junction.
 * `car` needs { x, z, h, speed, blinker? (1 = right, -1 = left, 0 = none) }.
 * `others` = list of other cars for the right-of-way rules.
 * Returns { go, reason } with reason in
 *   'go' | 'green' | 'box' | 'yellowGo' | 'rightOnRed' | 'red' | 'yellow' | 'yield'.
 */
export function canEnterJunction(L, signals, car, others = []) {
  const s = nextSignal(L, signals, car.x, car.z, car.h, 70);
  if (!s) return { go: true, reason: 'go' };
  // already inside (or just entering) the box: clear the junction
  if (s.along < s.stopAt) return { go: true, reason: 'box' };
  const dist = s.along - s.stopAt;
  const v = Math.abs(car.speed || 0);
  if (s.color === 'red') {
    const stopped = v < 0.6 && dist < 6;
    const rightTurn = car.blinker === 1;
    if (SIGNAL.rightOnRed && stopped && rightTurn) return { go: true, reason: 'rightOnRed' };
    return { go: false, reason: 'red' };
  }
  if (s.color === 'yellow') {
    const canStop = dist > SIGNAL.yellowZone + v * 0.35;
    return canStop ? { go: false, reason: 'yellow' } : { go: true, reason: 'yellowGo' };
  }
  // green: right-of-way against crossing traffic
  if (s.along < SIGNAL.boxHalf + 16) {
    for (const o of others) {
      if (!o || o === car) continue;
      if (Math.abs(o.x - s.cx) > 26 || Math.abs(o.z - s.cz) > 26) continue;
      const os = nextSignal(L, signals, o.x, o.z, o.h, 40);
      if (!os || os.i !== s.i || os.j !== s.j || os.axis === s.axis) continue;
      // a crossing car already in / entering the box keeps going
      if (os.along < SIGNAL.boxHalf + 2 && os.along > -SIGNAL.boxHalf && s.along < SIGNAL.boxHalf + 5) {
        return { go: false, reason: 'yield' };
      }
      // right-hand rule: a car approaching from the right has priority
      const f = headingVec(car.h);
      const rX = -f.z, rZ = f.x;
      const ox = o.x - car.x, oz = o.z - car.z;
      if (ox * rX + oz * rZ > 0) {
        const myDist = Math.max(0, dist), oDist = Math.max(0, os.along - os.stopAt);
        if (oDist < 16 && myDist < 16 && oDist < myDist + 0.5) return { go: false, reason: 'yield' };
      }
    }
  }
  return { go: true, reason: 'green' };
}

/**
 * Speed (m/s) a car should hold while approaching the next signal so it can
 * stop at the line in time. Returns `baseSpeed` when the way is clear.
 */
export function approachSpeed(L, signals, car, baseSpeed) {
  const s = nextSignal(L, signals, car.x, car.z, car.h, 58);
  if (!s) return baseSpeed;
  const dist = s.along - s.stopAt;
  if (dist <= 0.2 || dist > 46) return baseSpeed;
  const v = Math.abs(car.speed || 0);
  let mustStop = false;
  if (s.color === 'red') mustStop = !(SIGNAL.rightOnRed && car.blinker === 1 && v < 4);
  else if (s.color === 'yellow') mustStop = dist > SIGNAL.yellowZone + v * 0.35;
  if (!mustStop) return baseSpeed;
  // comfortable stop: v = sqrt(2·a·d), leaving a small creep gap at the line
  const stop = Math.sqrt(2 * SIGNAL.brakeDecel * Math.max(0, dist - 1.6));
  return clamp(stop, 0, baseSpeed);
}

/**
 * Did a car just run the red light? Call every tick with the previous
 * distance-to-stop-line; returns the signal record on the tick the stop line
 * is crossed against a red, else null. `prevAlong` is `nextSignal().along`
 * from the previous tick (pass `undefined` on the first tick after spawning).
 */
export function redLightCrossed(sig, prevAlong, speed) {
  if (!sig || prevAlong === undefined || prevAlong === null) return null;
  // crossed the line this tick, moving forward
  const crossed = prevAlong >= sig.stopAt && sig.along < sig.stopAt;
  if (!crossed || sig.color !== 'red' || (speed || 0) < 1.2) return null;
  return sig;
}
