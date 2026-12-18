/*
 * Engine tuning values that are not (yet) part of the shared contract.
 * Move to shared/src/constants.ts (via architect) once GAME_DESIGN fixes them.
 */

/** Heroes without a HeroDef whose attack range is at least this are ranged (T2.1 rule). */
export const RANGED_ATTACK_MIN_RANGE = 300;
/** Homing basic-attack projectile speed px/s (default when HeroDef has none). */
export const BASIC_PROJECTILE_SPEED = 1200;
/** Collision radius of a basic-attack projectile (visual + hit test). */
export const BASIC_PROJECTILE_RADIUS = 8;
/** Windup = this fraction of the attack period when HeroDef gives none. */
export const WINDUP_FRACTION = 0.3;
/** HeroDef windup never exceeds this fraction of the (sped up) attack period. */
export const MAX_WINDUP_FRACTION = 0.6;
/** During windup the target may move this far beyond attack range before the attack is cancelled. */
export const ATTACK_LEASH = 100;
/** Fountain heal zone radius around BaseDef.fountain. */
export const FOUNTAIN_RADIUS = 350;
/** Damage within this window before a hero death counts as an assist. */
export const ASSIST_WINDOW_MS = 10_000;
/** Soft hero separation: fraction of the overlap resolved per tick (split between both). */
export const SEPARATION_RATE = 0.25;
/** Soft hero separation: max push per hero per tick (px). */
export const SEPARATION_MAX_PUSH = 6;
