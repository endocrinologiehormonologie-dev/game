// Sahra City Driver — camera rig (pure): chase, hood, high orbit, bumper.

import { clamp, damp, lerp, headingVec, wrapAngle } from '../core/math.js';

export const CAMERA_MODES = ['chase', 'hood', 'orbit', 'bumper'];

export function createCamera() {
  return {
    x: 0, y: 6, z: 10,
    targetX: 0, targetY: 1.4, targetZ: 0,
    yaw: 0,          // smoothed orbit heading
    mode: 0,
    fov: 1.08,
    shake: 0,
    initialized: false,
  };
}

export function snapCamera(cam, car) {
  cam.initialized = false;
  cam.yaw = car.h;
  cam.shake = 0;
  updateCamera(cam, car, 1 / 60, 0);
}

/**
 * Update camera position/target. Returns the view { eye:[x,y,z], target:[x,y,z], fov }.
 */
export function updateCamera(cam, car, dt, orbitInput = 0) {
  const fwd = headingVec(car.h);
  const speed = car.speed || 0;
  const mode = cam.mode % 4;

  // orbit mode allows looking around with input; other modes follow the car
  const yawTarget = car.h + orbitInput;
  if (mode === 2) {
    // orbit uses its own yaw that can be nudged by input, but recentres slowly
    let dy = wrapAngle(orbitInput);
    cam.yaw = wrapAngle(cam.yaw + dy * Math.min(1, dt * 3) * 0.6);
  } else {
    cam.yaw = cam.yaw + wrapAngle(car.h - cam.yaw) * (1 - Math.exp(-5.5 * dt));
  }
  cam.yaw = mode === 2 ? cam.yaw : wrapAngle(cam.yaw);
  const dirX = Math.sin(cam.yaw), dirZ = -Math.cos(cam.yaw);

  let ex, ey, ez, tx, ty, tz, fovTarget;
  if (mode === 0) {
    // chase: behind and above, pulling back with speed
    const back = 7.6 + speed * 0.075;
    const up = 3.2 + speed * 0.018;
    ex = car.x - dirX * back; ey = up; ez = car.z - dirZ * back;
    tx = car.x + dirX * 4.5; ty = 1.5; tz = car.z + dirZ * 4.5;
    fovTarget = 1.06 + clamp(speed / 43, 0, 1) * 0.16;
  } else if (mode === 1) {
    // hood: over the bonnet, just ahead of the windscreen
    ex = car.x + fwd.x * 1.55; ey = 1.22; ez = car.z + fwd.z * 1.55;
    tx = car.x + fwd.x * 15; ty = 1.15; tz = car.z + fwd.z * 15;
    fovTarget = 1.14 + clamp(speed / 43, 0, 1) * 0.14;
  } else if (mode === 2) {
    // high orbit (near top-down, north-up feel like the minimap)
    ex = car.x - dirX * 16; ey = 26; ez = car.z - dirZ * 16;
    tx = car.x + dirX * 1.5; ty = 0.8; tz = car.z + dirZ * 1.5;
    fovTarget = 0.95;
  } else {
    // bumper: low at the very front of the car (the player mesh is hidden here)
    ex = car.x + fwd.x * 2.55; ey = 0.78; ez = car.z + fwd.z * 2.55;
    tx = car.x + fwd.x * 22; ty = 1.0; tz = car.z + fwd.z * 22;
    fovTarget = 1.2 + clamp(speed / 43, 0, 1) * 0.16;
  }

  if (!cam.initialized) {
    cam.x = ex; cam.y = ey; cam.z = ez;
    cam.targetX = tx; cam.targetY = ty; cam.targetZ = tz;
    cam.fov = fovTarget;
    cam.initialized = true;
  } else {
    const k = mode === 1 || mode === 3 ? 22 : 9.5;
    cam.x = damp(cam.x, ex, k, dt); cam.y = damp(cam.y, ey, k, dt); cam.z = damp(cam.z, ez, k, dt);
    // the look-at point tracks tighter so turning feels responsive
    const kt = 14;
    cam.targetX = damp(cam.targetX, tx, kt, dt); cam.targetY = damp(cam.targetY, ty, kt, dt); cam.targetZ = damp(cam.targetZ, tz, kt, dt);
    cam.fov = damp(cam.fov, fovTarget, 4, dt);
  }

  // impact / off-road shake
  cam.shake = Math.max(0, cam.shake - dt * 2.6);
  if (car.impact > 1.5) cam.shake = Math.min(1, cam.shake + Math.min(1, car.impact / 18));
  const shakeAmp = cam.shake * 0.22;
  const t = performance.now ? performance.now() * 0.001 : 0;
  const sx = Math.sin(t * 57.3) * shakeAmp, sy = Math.sin(t * 71.1 + 1.7) * shakeAmp * 0.6;

  return {
    eye: [cam.x + sx, cam.y + sy, cam.z],
    target: [cam.targetX, cam.targetY, cam.targetZ],
    fov: cam.fov,
  };
}

export function cycleCamera(cam) {
  cam.mode = (cam.mode + 1) % 4;
  return cam.mode;
}

export function setCameraMode(cam, mode) {
  cam.mode = clamp(mode | 0, 0, 3);
  cam.initialized = false;
  return cam.mode;
}
