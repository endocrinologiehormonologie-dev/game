// Sahra City Driver — vehicle damage & health (pure, deterministic).
//
// Any vehicle (player, traffic car, police car) carries `health` (0..100),
// `damage` (0..1, derived) and `wrecked` (boolean). Impacts add damage scaled
// by the relative speed; below a small threshold nothing happens (parking
// bumps). Damage degrades performance and changes how the car looks and
// sounds:
//   stage 0  < 0.15  intact
//   stage 1  < 0.40  dented (darkened paint, small shake)
//   stage 2  < 0.70  damaged (engine smoke, reduced power)
//   stage 3  < 1.00  badly damaged (heavy smoke, weak engine, tilt)
//   stage 4  = 1.00  wrecked (dead engine, fire + black smoke)

import { clamp } from '../core/math.js';

export const DAMAGE = {
  maxHealth: 100,
  minImpact: 3.2,       // impulses below this do nothing (m/s)
  wallScale: 1.5,       // damage units per (m/s) of wall impact above minImpact
  carScale: 1.8,        // damage units per (m/s) of closing speed car ↔ car
  pedScale: 4.0,        // damage units per (m/s) above 3.5 when hitting a walker
  pedMinImpact: 2.2,    // below this a pedestrian only stumbles
  pedKillSpeed: 11.0,   // a single hit at/above this speed is fatal
  stage1: 0.15,
  stage2: 0.40,
  stage3: 0.70,
  repairRate: 0,        // no auto repair
};

/** Fresh damage fields for any vehicle state. */
export function initDamage(entity) {
  entity.health = DAMAGE.maxHealth;
  entity.damage = 0;
  entity.wrecked = false;
  entity.lastCrash = 0;
  return entity;
}

/** Repair a vehicle back to showroom condition. */
export function repair(entity) {
  entity.health = DAMAGE.maxHealth;
  entity.damage = 0;
  entity.wrecked = false;
  return entity;
}

/**
 * Apply `amount` damage units to a vehicle. Returns the damage actually
 * applied (0 when already wrecked). Fires `entity.wrecked = true` at 0 health.
 */
export function applyDamage(entity, amount) {
  if (!entity || !(amount > 0)) return 0;
  if (entity.health === undefined) initDamage(entity);
  if (entity.wrecked) return 0;
  const before = entity.health;
  entity.health = clamp(entity.health - amount, 0, DAMAGE.maxHealth);
  entity.damage = 1 - entity.health / DAMAGE.maxHealth;
  if (entity.health <= 0) { entity.health = 0; entity.damage = 1; entity.wrecked = true; }
  return before - entity.health;
}

/** Convenience: raw wall/car impulse (m/s) → damage units. */
export function impactDamage(impulse, scale = DAMAGE.wallScale, minImpact = DAMAGE.minImpact) {
  return Math.max(0, (impulse - minImpact)) * scale;
}

/** Damage from a car ↔ car contact with closing speed `rel` (m/s). */
export function crashDamage(rel) {
  return impactDamage(rel, DAMAGE.carScale);
}

/** Visual / audio stage from damage (0..4). */
export function damageStage(damage) {
  if (!(damage > 0)) return 0;
  if (damage >= 1) return 4;
  if (damage >= DAMAGE.stage3) return 3;
  if (damage >= DAMAGE.stage2) return 2;
  if (damage >= DAMAGE.stage1) return 1;
  return 0;
}

/** 0..1 engine power multiplier: a damaged car accelerates and tops out slower. */
export function powerFactor(damage, wrecked) {
  if (wrecked) return 0;
  return clamp(1 - 0.5 * clamp(damage, 0, 1), 0.4, 1);
}

/** Soot / scorch tint applied to the car paint: [1,1,1] pristine → dark burnt. */
export function damageTint(damage) {
  const d = clamp(damage || 0, 0, 1);
  return [1 - 0.52 * d, 1 - 0.50 * d, 1 - 0.46 * d];
}

/** Should this vehicle emit engine smoke this frame? (stage ≥ 2) */
export function smokes(damage, wrecked) {
  return !!wrecked || (damage || 0) >= DAMAGE.stage2;
}
