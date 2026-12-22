// Sahra City Driver — arcade car physics (pure, deterministic, Node-testable).
// Coordinates: +X east, +Z south, heading h = compass bearing (0 = north = -Z,
// +PI/2 = east = +X). Steering right (D) increases h.

import { clamp, wrapAngle, headingVec, rightVec } from '../core/math.js';
import { initDamage, repair, applyDamage, impactDamage, powerFactor } from './damage.js';

export const CAR = {
  length: 4.3,
  width: 1.95,
  radius: 1.55,          // collision circle
  mass: 1200,
  accel: 17,             // m/s² throttle
  brakeForce: 34,
  reverseAccel: 9,
  maxSpeed: 43,          // m/s (~155 km/h)
  maxReverse: -11,
  drag: 0.45,            // quadratic drag coefficient (per m/s)
  rollResist: 0.9,       // constant deceleration when coasting
  steerMax: 0.62,        // rad of front-wheel angle at standstill
  steerFade: 0.085,      // steering authority fades with speed (1 / (1 + v*fade))
  wheelBase: 2.75,
  gripRoad: 9.0,         // lateral velocity damping (1/s)
  gripDrift: 1.35,       // when handbrake is held
  gripHandbrakeLong: 2.4,
  hbYawBoost: 1.45,
  wheelRadius: 0.36,
};

export function createCarState(x = 0, z = 0, h = 0) {
  const car = {
    x, z, h,
    vx: 0, vz: 0,           // world velocity
    vF: 0, vR: 0,           // body-frame velocity (forward, right)
    steer: 0,               // smoothed steering input [-1..1] (right positive)
    wheelSpin: 0,           // wheel rotation angle (rad)
    slip: 0,                // rear slip amount (for smoke/tyres)
    impact: 0,              // last collision impulse magnitude (camera shake / sfx)
    offroad: false,
    throttle: 0, brake: 0,
    yawRate: 0,
    speed: 0,
    health: 100, damage: 0, wrecked: false,
    blinker: 0,             // 0 none, -1 left indicator, +1 right indicator
    crash: 0,               // damage applied this tick (for sfx / hud)
  };
  initDamage(car);
  return car;
}

/**
 * Advance the car by dt.
 * @param car     state (mutated)
 * @param input   { throttle:-1..1, steer:-1..1 (right +), handbrake:boolean }
 * @param world   { hash, roadHalf:{x0,x1,z0,z1}, gateWidth }  — collision source
 * @param dt      seconds (use fixed 1/120)
 * @returns events { collided:boolean, impact:number }
 */
export function stepCar(car, input, world, dt) {
  const throttle = clamp(input.throttle || 0, -1, 1);
  const steerIn = clamp(input.steer || 0, -1, 1);
  const hb = !!input.handbrake;
  // damage: a broken engine loses power; a wrecked one is dead
  if (car.health === undefined) initDamage(car);
  const power = powerFactor(car.damage, car.wrecked);

  const fwd = headingVec(car.h);
  const right = rightVec(car.h);
  let vF = car.vx * fwd.x + car.vz * fwd.z;
  let vR = car.vx * right.x + car.vz * right.z;

  // --- longitudinal forces
  const MAX = CAR.maxSpeed;
  if (throttle > 0.01 && power > 0) {
    if (vF < -0.5) vF += CAR.brakeForce * throttle * dt;         // braking out of reverse
    else {
      const falloff = 1 - clamp(vF / (MAX * power), 0, 1) * 0.82; // engine torque falls with speed
      vF += CAR.accel * throttle * falloff * power * dt;
    }
  } else if (throttle < -0.01 && !car.wrecked) {
    if (vF > 0.5) vF += CAR.brakeForce * throttle * dt * (0.6 + 0.4 * power); // braking
    else if (vF > CAR.maxReverse) vF += CAR.reverseAccel * throttle * dt * power; // reversing
  }
  // drag + rolling resistance
  const speedAbs = Math.abs(vF);
  const dragAcc = CAR.drag * 0.004 * vF * speedAbs + Math.sign(vF) * (throttle === 0 ? CAR.rollResist : 0.25);
  vF -= dragAcc * dt;
  if (throttle === 0 && Math.abs(vF) < 0.25) vF = 0;
  // hard speed limits (a damaged engine tops out lower)
  const maxNow = CAR.maxSpeed * Math.max(0.38, power);
  if (vF > maxNow) vF = maxNow;
  if (vF < CAR.maxReverse) vF = CAR.maxReverse;

  // handbrake slows the car and cuts rear grip
  if (hb) vF *= Math.max(0, 1 - CAR.gripHandbrakeLong * dt);

  // --- steering (bicycle model: yaw rate = v/L * tan(steer))
  // Steering authority shrinks with speed so high-speed steering is stable.
  const steerTarget = steerIn;
  const steerRate = 7.0;
  car.steer += clamp(steerTarget - car.steer, -steerRate * dt, steerRate * dt);
  const speedSteer = CAR.steerMax / (1 + Math.abs(vF) * CAR.steerFade);
  const steerAngle = car.steer * speedSteer;
  const yawRate = (vF / CAR.wheelBase) * Math.tan(steerAngle) * (hb ? CAR.hbYawBoost : 1);
  car.h = wrapAngle(car.h + yawRate * dt);
  car.yawRate = yawRate;

  // --- lateral grip: how quickly lateral velocity is killed
  const grip = hb ? CAR.gripDrift : (car.offroad ? CAR.gripRoad * 0.55 : CAR.gripRoad);
  const latKeep = Math.max(0, 1 - grip * dt);
  vR *= latKeep;
  if (hb && Math.abs(vF) > 4) {
    // handbrake also induces some rotation-slide coupling (drift feel)
    vR += -yawRate * vF * 0.22 * dt;
  }

  // recombine body-frame velocity using the *new* heading so the velocity
  // vector lags behind the car's heading when grip is low → visual drift.
  const fwd2 = headingVec(car.h);
  const right2 = rightVec(car.h);
  car.vx = fwd2.x * vF + right2.x * vR;
  car.vz = fwd2.z * vF + right2.z * vR;

  // --- integrate position
  car.x += car.vx * dt;
  car.z += car.vz * dt;

  // --- collisions against static AABB colliders (circle vs AABB)
  let impact = 0;
  const R = CAR.radius;
  if (world && world.hash) {
    const near = world.hash.query(car.x, car.z, R + 2);
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      const dx = car.x - c.x, dz = car.z - c.z;
      if (Math.abs(dx) > c.hw + R || Math.abs(dz) > c.hd + R) continue;
      const px = c.hw + R - Math.abs(dx);
      const pz = c.hd + R - Math.abs(dz);
      if (px < pz) {
        const s = dx >= 0 ? 1 : -1;
        car.x = c.x + s * (c.hw + R);
        const vn = car.vx * s;
        if (vn < 0) {
          impact = Math.max(impact, -vn);
          car.vx = -car.vx * 0.22;        // bounce
          car.vz *= 0.72;                 // scrub along the wall
        }
      } else {
        const s = dz >= 0 ? 1 : -1;
        car.z = c.z + s * (c.hd + R);
        const vn = car.vz * s;
        if (vn < 0) {
          impact = Math.max(impact, -vn);
          car.vz = -car.vz * 0.22;
          car.vx *= 0.72;
        }
      }
    }
  }

  // --- play boundary (soft outer wall)
  const B = world && world.bound ? world.bound : 880;
  if (car.x < -B) { car.x = -B; if (car.vx < 0) { impact = Math.max(impact, -car.vx); car.vx *= -0.2; } }
  if (car.x > B) { car.x = B; if (car.vx > 0) { impact = Math.max(impact, car.vx); car.vx *= -0.2; } }
  if (car.z < -B) { car.z = -B; if (car.vz < 0) { impact = Math.max(impact, -car.vz); car.vz *= -0.2; } }
  if (car.z > B) { car.z = B; if (car.vz > 0) { impact = Math.max(impact, car.vz); car.vz *= -0.2; } }

  // --- derived state
  car.impact = impact;
  car.vF = car.vx * fwd2.x + car.vz * fwd2.z;
  car.vR = car.vx * right2.x + car.vz * right2.z;
  car.speed = Math.hypot(car.vx, car.vz);
  car.slip = Math.abs(car.vR);
  car.wheelSpin += (car.vF / CAR.wheelRadius) * dt;
  car.throttle = throttle;
  car.brake = throttle < 0 && car.vF > 0.5 ? 1 : 0;
  car.offroad = world && world.roadBounds ? isOffroad(car.x, car.z, world.roadBounds) : false;
  // --- crash damage from the impulse that just happened
  car.crash = 0;
  if (impact > 0.5) {
    const dmg = impactDamage(impact);
    if (dmg > 0) car.crash = applyDamage(car, dmg);
  }
  return { collided: impact > 0.5, impact, crash: car.crash };
}

/** True when the car is outside the asphalt (on sand → lower grip + dust). */
export function isOffroad(x, z, roadBounds) {
  const { half, near, grid, streetC, roadHalf } = roadBounds;
  const inside = Math.abs(x) <= half && Math.abs(z) <= half;
  if (!inside) {
    // gate stubs are a road too
    const onStubX = Math.abs(x - streetC(4)) <= roadHalf && Math.abs(z) <= half + 190;
    const onStubZ = Math.abs(z - streetC(4)) <= roadHalf && Math.abs(x) <= half + 190;
    return !(onStubX || onStubZ);
  }
  void near; void grid;
  // near any street centre line?
  const i = Math.round((x + half - roadHalf) / (streetC(1) - streetC(0)));
  const j = Math.round((z + half - roadHalf) / (streetC(1) - streetC(0)));
  const ci = clamp(i, 0, 8), cj = clamp(j, 0, 8);
  const dx = Math.abs(x - streetC(ci)), dz = Math.abs(z - streetC(cj));
  return Math.min(dx, dz) > roadHalf;
}

/** Reset onto a given road spot. */
export function resetCar(car, x, z, h) {
  car.x = x; car.z = z; car.h = h;
  car.vx = 0; car.vz = 0; car.vF = 0; car.vR = 0;
  car.steer = 0; car.slip = 0; car.impact = 0; car.yawRate = 0; car.speed = 0;
  car.blinker = 0; car.crash = 0;
  repair(car);
  return car;
}
