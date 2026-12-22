// Sahra City Driver — pedestrian NPCs (pure simulation; no GL, no DOM).
//
// Pedestrians walk the sidewalk ring of each city block (the 4 m strip of
// paving between the kerb and the buildings). When they reach one of the
// painted zebra crossings on their route they may step off the kerb, walk
// straight across the road along the crossing and join the sidewalk ring of
// the block opposite (reversing ring direction so they keep heading the same
// way geographically). They occasionally pause to look around, and they hurry
// and dodge sideways when a car comes close.

import { clamp, damp, wrapAngle } from '../core/math.js';
import { DAMAGE } from './damage.js';

export const PED = {
  sidewalkY: 0.14,      // top of the paving (matches city.js walkH)
  roadY: 0.05,          // asphalt height (crossing the street)
  stride: 1.45,         // metres per full walk cycle
  insetMin: 0.70,       // ring inset from the block edge (clear of lamps/trees)
  insetMax: 0.90,
  walkMin: 0.95,
  walkMax: 1.75,
  crossChance: 0.34,    // chance to take a crossing when passing one
  alertRadius: 4.6,     // car proximity that triggers a dodge
  evadeMax: 0.20,       // max sideways dodge from the ring line
  kidChance: 0.12,
  // ---- injuries: a car that actually touches a walker knocks them down
  bodyRadius: 0.42,     // pedestrian body radius for car contact
  hitSpeed: 2.6,        // car speed above which contact knocks the walker down
  stumbleSpeed: 1.2,    // slower contact only stumbles (no damage)
  downTime: 1.6,        // seconds lying on the ground before getting up (if alive)
  injuredSpeedK: 0.45,  // walking speed multiplier while hurt
  hurtLimit: 55,        // health below which a walker is "injured" (limping)
  reviveTime: 14,       // a dead walker is replaced after this long (new pedestrian)
};

// ---------------------------------------------------------------- looks
const SKIN = [[0.87, 0.69, 0.53], [0.78, 0.59, 0.44], [0.66, 0.47, 0.34], [0.93, 0.78, 0.64], [0.55, 0.38, 0.28]];
const HAIR = [[0.09, 0.07, 0.06], [0.17, 0.11, 0.08], [0.30, 0.21, 0.14], [0.56, 0.56, 0.57], [0.42, 0.32, 0.22]];
const THOBE = [[0.96, 0.95, 0.91], [0.91, 0.89, 0.81], [0.93, 0.93, 0.95], [0.83, 0.81, 0.73], [0.36, 0.43, 0.55], [0.55, 0.50, 0.43], [0.78, 0.70, 0.55], [0.64, 0.70, 0.76]];
const SHIRT = [[0.80, 0.30, 0.26], [0.24, 0.42, 0.64], [0.30, 0.52, 0.38], [0.86, 0.76, 0.44], [0.90, 0.90, 0.88], [0.44, 0.36, 0.58], [0.22, 0.24, 0.28], [0.70, 0.50, 0.30], [0.26, 0.56, 0.60]];
const PANTS = [[0.16, 0.18, 0.24], [0.24, 0.24, 0.26], [0.34, 0.30, 0.24], [0.14, 0.20, 0.32], [0.42, 0.38, 0.30], [0.20, 0.22, 0.20]];
const HIJAB = [[0.12, 0.12, 0.14], [0.30, 0.22, 0.36], [0.18, 0.30, 0.44], [0.48, 0.22, 0.28], [0.72, 0.68, 0.60], [0.22, 0.36, 0.32], [0.86, 0.84, 0.80]];
const ABAYA = [[0.10, 0.10, 0.12], [0.15, 0.13, 0.18], [0.20, 0.16, 0.20], [0.12, 0.16, 0.22], [0.24, 0.20, 0.18]];
const DRESS = [[0.62, 0.24, 0.30], [0.22, 0.40, 0.56], [0.34, 0.50, 0.36], [0.72, 0.56, 0.26], [0.46, 0.34, 0.58], [0.80, 0.76, 0.68]];
const SHOE = [[0.10, 0.10, 0.11], [0.28, 0.20, 0.14], [0.60, 0.58, 0.54], [0.16, 0.18, 0.22]];
const CAP = [[0.90, 0.90, 0.88], [0.75, 0.20, 0.18], [0.18, 0.28, 0.46], [0.22, 0.22, 0.24], [0.86, 0.78, 0.52]];
const GHUTRA = [[0.95, 0.94, 0.90], [0.90, 0.88, 0.82], [0.82, 0.84, 0.88], [0.68, 0.66, 0.62]];

const pick = (rng, arr) => arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];

/** Build a random pedestrian outfit / body description from a seeded rng. */
export function makePedLook(rng) {
  const r = rng();
  const style = r < 0.40 ? 'thobe' : r < 0.66 ? 'casual' : r < 0.78 ? 'jacket' : r < 0.91 ? 'abaya' : 'dress';
  const female = style === 'abaya' || style === 'dress';
  const kid = rng() < PED.kidChance;
  const skin = pick(rng, SKIN);
  const look = {
    style, female, kid, skin,
    height: kid ? 0.66 + rng() * 0.10 : 0.94 + rng() * 0.12,
    build: kid ? 0.86 + rng() * 0.1 : 0.92 + rng() * 0.16,
    hair: pick(rng, HAIR),
    headwear: 'hair', head: null,
    sleeveLong: true,
    shoe: pick(rng, SHOE),
    top: [0.8, 0.8, 0.8], bottom: [0.2, 0.2, 0.24],
  };
  if (style === 'thobe') {
    look.top = pick(rng, THOBE);
    look.bottom = look.top;
    const hw = rng();
    if (hw < 0.42) { look.headwear = 'ghutra'; look.head = pick(rng, GHUTRA); }
    else if (hw < 0.60) { look.headwear = 'cap'; look.head = pick(rng, CAP); }
  } else if (style === 'casual') {
    look.top = pick(rng, SHIRT);
    look.bottom = pick(rng, PANTS);
    look.sleeveLong = rng() < 0.45;
    if (rng() < 0.25) { look.headwear = 'cap'; look.head = pick(rng, CAP); }
  } else if (style === 'jacket') {
    const c = pick(rng, SHIRT);
    look.top = [c[0] * 0.72, c[1] * 0.72, c[2] * 0.76];
    look.bottom = pick(rng, PANTS);
    if (rng() < 0.2) { look.headwear = 'cap'; look.head = pick(rng, CAP); }
  } else if (style === 'abaya') {
    look.top = pick(rng, ABAYA);
    look.bottom = look.top;
    look.headwear = 'hijab';
    look.head = pick(rng, HIJAB);
  } else {
    look.top = pick(rng, SHIRT);
    look.bottom = pick(rng, DRESS);
    if (rng() < 0.6) { look.headwear = 'hijab'; look.head = pick(rng, HIJAB); }
  }
  return look;
}

// ---------------------------------------------------------------- block ring
/** Sidewalk ring rectangle around block (bx, bz) at `inset` metres from the block edge. */
export function makeRing(layout, bx, bz, inset) {
  const x0 = layout.blockA(bx), z0 = layout.blockA(bz);
  const size = layout.BLOCK;
  const xL = x0 + inset, xR = x0 + size - inset, zT = z0 + inset, zB = z0 + size - inset;
  const len = size - 2 * inset;
  return { bx, bz, x0, z0, inset, xL, xR, zT, zB, len, perim: 4 * len };
}

/** Point on the ring at arc-length s (0..perim). Edge order: N→E→S→W (clockwise from above). */
export function ringPoint(ring, s) {
  const L = ring.len, P = ring.perim;
  s = ((s % P) + P) % P;
  const e = Math.floor(s / L);
  const t = (s - e * L) / L;
  if (e === 0) return { x: ring.xL + t * L, z: ring.zT };
  if (e === 1) return { x: ring.xR, z: ring.zT + t * L };
  if (e === 2) return { x: ring.xR - t * L, z: ring.zB };
  return { x: ring.xL, z: ring.zB - t * L };
}

/** Driving heading (rad) of the ring tangent at s for travel direction dir (+1 / -1). */
export function ringHeading(ring, s, dir) {
  const a = ringPoint(ring, s);
  const b = ringPoint(ring, s + dir * 0.6);
  return Math.atan2(b.x - a.x, -(b.z - a.z));
}

/** Arc-length position of a point lying on the ring (clamped to the nearest edge). */
export function ringArc(ring, x, z) {
  const L = ring.len;
  const dT = Math.abs(z - ring.zT), dB = Math.abs(z - ring.zB);
  const dL = Math.abs(x - ring.xL), dR = Math.abs(x - ring.xR);
  const m = Math.min(dT, dB, dL, dR);
  if (m === dT) return clamp(x - ring.xL, 0, L);
  if (m === dR) return L + clamp(z - ring.zT, 0, L);
  if (m === dB) return 2 * L + clamp(ring.xR - x, 0, L);
  return 3 * L + clamp(ring.zB - z, 0, L);
}

/**
 * Crosswalk links for a ped walking the ring of block (bx, bz) at `inset`.
 * Each link is a take-off point on this ring (s, x, z) that leads straight
 * across the road along a painted zebra crossing to the opposite block's ring
 * (tx, tz, toS on block toBx/toBz). There are two crossings per block edge
 * (one near each corner), gated on the neighbouring block existing.
 */
export function buildPedLinks(layout, bx, bz, inset) {
  const { GRID, BLOCK } = layout;
  const x0 = layout.blockA(bx), z0 = layout.blockA(bz);
  const r = inset;
  const L = BLOCK - 2 * r;
  const xL = x0 + r, xR = x0 + BLOCK - r, zT = z0 + r, zB = z0 + BLOCK - r;
  const links = [];
  const off = 2.6;                         // zebra centre offset from the block corner
  const lo = off, hi = BLOCK - off;
  if (bx > 0) {                            // west edge → west neighbour's east edge
    const tx = x0 - 16 - r;
    for (const zc of [z0 + lo, z0 + hi]) {
      links.push({ s: 3 * L + (zB - zc), x: xL, z: zc, tx, tz: zc, toBx: bx - 1, toBz: bz, toS: L + (zc - zT) });
    }
  }
  if (bx < GRID - 1) {                     // east edge → east neighbour's west edge
    const tx = x0 + BLOCK + 16 + r;
    for (const zc of [z0 + lo, z0 + hi]) {
      links.push({ s: L + (zc - zT), x: xR, z: zc, tx, tz: zc, toBx: bx + 1, toBz: bz, toS: 3 * L + (zB - zc) });
    }
  }
  if (bz > 0) {                            // north edge → north neighbour's south edge
    const tz = z0 - 16 - r;
    for (const xc of [x0 + lo, x0 + hi]) {
      links.push({ s: xc - xL, x: xc, z: zT, tx: xc, tz, toBx: bx, toBz: bz - 1, toS: 2 * L + (xR - xc) });
    }
  }
  if (bz < GRID - 1) {                     // south edge → south neighbour's north edge
    const tz = z0 + BLOCK + 16 + r;
    for (const xc of [x0 + lo, x0 + hi]) {
      links.push({ s: 2 * L + (xR - xc), x: xc, z: zB, tx: xc, tz, toBx: bx, toBz: bz + 1, toS: xc - xL });
    }
  }
  return links;
}

// ---------------------------------------------------------------- state
/**
 * Create the pedestrian population: 1–3 people per city block, each walking
 * the block's sidewalk ring at their own pace/direction. Deterministic for a
 * given seedRng.
 */
export function createPedestrians(layout, seedRng, stepRng) {
  const list = [];
  let id = 0;
  const { GRID } = layout;
  for (let bx = 0; bx < GRID; bx++) {
    for (let bz = 0; bz < GRID; bz++) {
      const n = 1 + Math.floor(seedRng() * 2.75); // 1..3 (2 on average)
      for (let k = 0; k < n; k++) {
        const inset = PED.insetMin + seedRng() * (PED.insetMax - PED.insetMin);
        const ring = makeRing(layout, bx, bz, inset);
        const look = makePedLook(seedRng);
        const baseSpeed = (look.kid ? 0.82 : 1) * (PED.walkMin + seedRng() * (PED.walkMax - PED.walkMin));
        const s = seedRng() * ring.perim;
        const dir = seedRng() < 0.5 ? 1 : -1;
        const pt = ringPoint(ring, s);
        const p = {
          id: id++, bx, bz, inset, ring,
          links: buildPedLinks(layout, bx, bz, inset),
          s, dir, baseSpeed, speed: baseSpeed,
          x: pt.x, z: pt.z, y: PED.sidewalkY,
          h: ringHeading(ring, s, dir),
          phase: seedRng() * Math.PI * 2, amp: 1, bob: 0,
          ox: 0, oz: 0, idle: 0, alert: 0, hurry: 0,
          mode: 'ring', cross: null, crossings: 0,
          look,
          health: 100, hurt: 0,          // 0..100; hurt > 0 after a hit
          down: 0,                       // seconds left lying on the ground
          fall: 0,                       // 0 standing .. 1 lying flat (animated)
          dead: false, deadTime: 0,
          hitTimer: 0,                   // cooldown so one impact counts once
          vx: 0, vz: 0,                  // knock-back velocity while airborne/down
          downYaw: 0, downPitch: 0,      // lying pose
          lastHitBy: null,
          deaths: 0,
        };
        list.push(p);
      }
    }
  }
  return { list, layout, rng: stepRng || seedRng, time: 0 };
}

function placeOnRing(p, layout) {
  p.ring = makeRing(layout, p.bx, p.bz, p.inset);
  p.links = buildPedLinks(layout, p.bx, p.bz, p.inset);
  const pt = ringPoint(p.ring, p.s);
  p.x = pt.x; p.z = pt.z;
  p.h = ringHeading(p.ring, p.s, p.dir);
}

/**
 * Advance every pedestrian by dt. `car` may be null; `opts.cars` may be an
 * extra list of vehicles (traffic, police) that can hit walkers too.
 * Returns events: [{type:'hit'|'injured'|'dead', x, z, ped, by, speed}]
 * (`state.events` is always reset; the return value is the same array).
 */
export function stepPedestrians(state, car, dt, opts = {}) {
  const events = [];
  if (!state || !state.list) return events;
  state.events = events;
  state.time += dt;
  const rng = state.rng;
  const list = state.list;
  const layout = state.layout;
  const cars = [];
  if (car) cars.push(car);
  if (opts.cars) for (const c of opts.cars) if (c && !c.wrecked) cars.push(c);
  const hitSpeed = PED.hitSpeed;
  const touched = opts.hitBy ? null : car;   // only the player is credited with deaths/crime

  for (let i = 0; i < list.length; i++) {
    const p = list[i];

    // ---- dying: fade out and respawn elsewhere on the same block
    if (p.dead) {
      p.deadTime += dt;
      p.fall = Math.min(1, p.fall + dt * 5);
      p.vx *= Math.max(0, 1 - 2.5 * dt); p.vz *= Math.max(0, 1 - 2.5 * dt);
      p.x += p.vx * dt; p.z += p.vz * dt;
      if (p.deadTime > PED.reviveTime) respawnPed(p, layout, rng);
      continue;
    }

    // ---- knocked down: slide to a stop, then either get up (hurt) or die
    if (p.down > 0) {
      p.down -= dt;
      p.fall = Math.min(1, p.fall + dt * 5.5);
      p.vx *= Math.max(0, 1 - 3.2 * dt); p.vz *= Math.max(0, 1 - 3.2 * dt);
      p.x += p.vx * dt; p.z += p.vz * dt;
      p.y = Math.max(PED.roadY, damp(p.y, PED.roadY, 8, dt));
      p.amp = damp(p.amp, 0, 10, dt);
      p.speed = 0;
      if (p.down <= 0) {
        p.down = 0;
        if (p.health <= 0) { p.dead = true; p.deadTime = 0; p.deaths++; events.push({ type: 'dead', x: p.x, z: p.z, ped: p, by: p.lastHitBy, speed: p.hitSpeed || 0 }); }
      }
      continue;
    }
    if (p.hitTimer > 0) p.hitTimer -= dt;
    if (p.fall > 0) p.fall = Math.max(0, p.fall - dt * 3.2);   // getting back up

    // ---- car contact: a hit knocks the walker down and costs health
    if (cars.length && p.hitTimer <= 0) {
      for (let k = 0; k < cars.length; k++) {
        const c = cars[k];
        const dx = p.x - c.x, dz = p.z - c.z;
        const d2 = dx * dx + dz * dz;
        // contact test: an oriented car footprint when the car has a heading
        // (real vehicles), otherwise a plain body circle
        let contact = false;
        if (typeof c.h === 'number' && isFinite(c.h)) {
          const fx = Math.sin(c.h), fz = -Math.cos(c.h);
          const along = dx * fx + dz * fz;
          const lat = -dx * fz + dz * fx;
          const halfL = (c.halfLen === undefined ? 2.05 : c.halfLen) + PED.bodyRadius * 0.6;
          const halfW = (c.halfWid === undefined ? 0.98 : c.halfWid) + PED.bodyRadius * 0.8;
          contact = Math.abs(along) < halfL && Math.abs(lat) < halfW;
        } else {
          const reach = (c.radius || 1.15) + PED.bodyRadius;
          contact = d2 < reach * reach;
        }
        if (!contact) continue;
        const cs = Math.hypot(c.vx || 0, c.vz || 0) || Math.abs(c.speed || 0);
        if (cs < PED.stumbleSpeed) break;
        // knock the walker along the car's motion (plus a little radial push)
        const l = Math.hypot(c.vx || 0, c.vz || 0) || 1;
        const hh = typeof c.h === 'number' && isFinite(c.h) ? c.h : 0;
        const vx = c.vx || Math.sin(hh) * cs, vz = c.vz || -Math.cos(hh) * cs;
        const kx = (vx / l) * cs * 0.75 + (d2 > 0.01 ? dx / Math.sqrt(d2) * 1.4 * cs * 0.25 : 0);
        const kz = (vz / l) * cs * 0.75 + (d2 > 0.01 ? dz / Math.sqrt(d2) * 1.4 * cs * 0.25 : 0);
        p.hitTimer = 0.9;
        p.lastHitBy = c;
        p.hitSpeed = cs;
        p.vx = kx; p.vz = kz;
        const dmg = cs >= DAMAGE.pedKillSpeed ? 100 : Math.max(12, (cs - PED.stumbleSpeed) * DAMAGE.pedScale * 2.2);
        p.health = Math.max(0, p.health - dmg);
        p.hurt = Math.max(p.hurt, 1);
        p.hurry = 0; p.alert = 0;
        p.down = PED.downTime * (p.health <= 0 ? 0.55 : 1);
        p.downYaw = Math.atan2(kx, -kz);
        p.downPitch = 0;
        p.fall = Math.max(p.fall, 0.02);
        p.ox = 0; p.oz = 0; p.mode = 'ring'; p.cross = null;
        events.push({ type: 'hit', x: p.x, z: p.z, ped: p, by: c, speed: cs });
        if (p.health <= 0) {
          // fatal on impact: dies shortly after landing (event fires when down ends)
          p.down = Math.min(p.down, 0.55);
        } else {
          events.push({ type: 'injured', x: p.x, z: p.z, ped: p, by: c, speed: cs });
        }
        break;
      }
      if (p.down > 0) { p.amp = damp(p.amp, 0, 10, dt); continue; }
    }

    // ---- car proximity: alert, dodge sideways, hurry
    if (car) {
      const cdx = p.x - car.x, cdz = p.z - car.z;
      const cdist = Math.hypot(cdx, cdz);
      if (cdist < PED.alertRadius) {
        p.alert = 1.1;
        const cspeed = Math.abs(car.speed || 0);
        if (cspeed > 2.5 && cdist < 3.8) p.hurry = 1.0;
        if (cdist > 0.05) {
          const k = (1 - cdist / PED.alertRadius) * 2.6 * dt;
          p.ox += (cdx / cdist) * k;
          p.oz += (cdz / cdist) * k;
        }
      }
    }
    if (p.alert > 0) p.alert = Math.max(0, p.alert - dt);
    if (p.hurry > 0) p.hurry = Math.max(0, p.hurry - dt);
    const off = Math.hypot(p.ox, p.oz);
    if (off > PED.evadeMax) { const k = PED.evadeMax / off; p.ox *= k; p.oz *= k; }
    const back = 1 - Math.exp(-1.8 * dt);
    p.ox -= p.ox * back; p.oz -= p.oz * back;

    if (p.mode === 'cross') {
      // ---- straight across the road on the zebra crossing
      const c = p.cross;
      let target = p.baseSpeed * 1.16 * (p.hurry > 0 ? 1.5 : 1);
      p.speed = damp(p.speed, target, 5, dt);
      c.t += (p.speed * dt) / c.len;
      if (c.t >= 1) {
        p.bx = c.toBx; p.bz = c.toBz;
        p.ring = makeRing(layout, p.bx, p.bz, p.inset);
        p.links = buildPedLinks(layout, p.bx, p.bz, p.inset);
        p.s = c.toS;
        p.dir = -p.dir;                    // keep heading the same way geographically
        p.mode = 'ring'; p.cross = null;
        p.x = c.tx; p.z = c.tz;
        p.speed = p.baseSpeed;
        p.phase += Math.PI;                // continue the stride across the kerb
      } else {
        p.x = c.x + (c.tx - c.x) * c.t + p.ox;
        p.z = c.z + (c.tz - c.z) * c.t + p.oz;
        const th = Math.atan2(c.tx - c.x, -(c.tz - c.z));
        p.h = wrapAngle(p.h + wrapAngle(th - p.h) * (1 - Math.exp(-9 * dt)));
        p.y = damp(p.y, PED.roadY, 8, dt);
      }
    } else {
      // ---- walking the sidewalk ring
      if (p.idle > 0) {
        p.idle -= dt;
        p.speed = damp(p.speed, 0, 7, dt);
      } else {
        if (p.speed > 0.4 && rng() < 0.012 * dt) p.idle = 1.0 + rng() * 2.6;
        const target = p.baseSpeed * (p.hurry > 0 ? 1.5 : 1);
        p.speed = damp(p.speed, target, 3.4, dt);
      }
      if (p.hurt > 0) { p.speed = Math.min(p.speed, p.baseSpeed * PED.injuredSpeedK); }
      const ds = p.dir * p.speed * dt;
      const perim = p.ring.perim;
      let took = false;
      if (p.speed > 0.35 && p.idle <= 0 && p.links.length) {
        for (let k = 0; k < p.links.length; k++) {
          const lk = p.links[k];
          let along = p.dir > 0 ? (lk.s - p.s) : (p.s - lk.s);
          along = ((along % perim) + perim) % perim;
          if (along <= Math.abs(ds) + 0.005) {
            if (rng() < PED.crossChance) {
              const len = Math.max(1, Math.hypot(lk.tx - lk.x, lk.tz - lk.z));
              p.x = lk.x; p.z = lk.z; p.s = lk.s;
              p.mode = 'cross';
              p.cross = { x: lk.x, z: lk.z, tx: lk.tx, tz: lk.tz, toBx: lk.toBx, toBz: lk.toBz, toS: lk.toS, t: 0, len };
              p.crossings++;
              took = true;
            }
            break;                         // only the next link in travel order
          }
        }
      }
      if (!took) {
        p.s = (((p.s + ds) % perim) + perim) % perim;
        const pt = ringPoint(p.ring, p.s);
        p.x = pt.x + p.ox;
        p.z = pt.z + p.oz;
        const th = ringHeading(p.ring, p.s, p.dir);
        p.h = wrapAngle(p.h + wrapAngle(th - p.h) * (1 - Math.exp(-8 * dt)));
        p.y = damp(p.y, PED.sidewalkY, 8, dt);
      }
    }

    // ---- walk cycle: phase, stride amplitude and the little hip drop at full stride
    const stride = PED.stride * (p.look.kid ? 0.72 : 1);
    p.phase += (p.speed * dt / stride) * Math.PI * 2;
    if (p.phase > Math.PI * 2) p.phase -= Math.PI * 2;
    p.amp = damp(p.amp, p.speed > 0.2 ? 1 : 0, 6, dt);
    const spread = Math.abs(Math.sin(p.phase)) * p.amp;
    p.bob = -0.86 * (1 - Math.cos(0.40 * spread)) * 0.8;
    // hurt walkers slow to a limp and recover health slowly over time
    if (p.hurt > 0) {
      p.hurt = Math.max(0, p.hurt - 0.06 * dt);
      if (p.health < 100 && p.hurt <= 0.02) p.health = Math.min(100, p.health + 1.2 * dt);
    }
  }
  void touched;
  return events;
}

/** Replace a dead walker with a fresh one on the same block (same slot). */
function respawnPed(p, layout, rng) {
  p.dead = false; p.deadTime = 0; p.down = 0; p.hurt = 0; p.health = 100; p.fall = 0;
  p.hitTimer = 0; p.vx = 0; p.vz = 0; p.ox = 0; p.oz = 0;
  p.mode = 'ring'; p.cross = null;
  p.inset = PED.insetMin + rng() * (PED.insetMax - PED.insetMin);
  p.ring = makeRing(layout, p.bx, p.bz, p.inset);
  p.links = buildPedLinks(layout, p.bx, p.bz, p.inset);
  p.s = rng() * p.ring.perim;
  p.dir = rng() < 0.5 ? 1 : -1;
  const pt = ringPoint(p.ring, p.s);
  p.x = pt.x; p.z = pt.z; p.y = PED.sidewalkY;
  p.h = ringHeading(p.ring, p.s, p.dir);
  p.look = makePedLook(rng);
  p.baseSpeed = (p.look.kid ? 0.82 : 1) * (PED.walkMin + rng() * (PED.walkMax - PED.walkMin));
  p.speed = p.baseSpeed;
}

/** Number of walkers currently dead / injured / down on the ground. */
export function pedCasualties(state) {
  let dead = 0, injured = 0, down = 0;
  for (const p of state.list) {
    if (p.dead) dead++;
    else if (p.hurt > 0 || p.health < 100) injured++;
    if (p.down > 0) down++;
  }
  return { dead, injured, down };
}

export { placeOnRing };
