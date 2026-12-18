/*
 * System 7 – combat (basic attacks). GAME_DESIGN §3:
 *  - `attack {targetId}` locks an enemy; `attack {point}` locks the enemy nearest `point`
 *    within BASIC_ATTACK_PICK_RADIUS; `stopAttack` releases the lock.
 *  - Range is measured edge to edge (center distance − both radii).
 *  - Out of range → the movement system walks toward the target (auto-approach, no pathfinding).
 *  - In range and not moving by WASD → attack timer: windup (~30% of the period), then the
 *    melee hit is queued / the homing projectile is fired. WASD movement during windup cancels it.
 *
 * Attack timing keeps the nominal start time (fractional ticks) so the long-run rate equals
 * attackSpeed exactly despite the 50 ms tick.
 */
import { BASIC_ATTACK_PICK_RADIUS, TICK_MS, type Team, type Vec2 } from '@rift/shared';
import type { SimHero } from '../types';
import { ATTACK_LEASH, BASIC_PROJECTILE_RADIUS, MAX_WINDUP_FRACTION, WINDUP_FRACTION } from '../tuning';
import type { World } from '../World';

/** Edge-to-edge distance between two circles (negative when overlapping). */
export function edgeDistance(a: { x: number; y: number; radius: number }, b: { x: number; y: number; radius: number }): number {
  return Math.hypot(b.x - a.x, b.y - a.y) - a.radius - b.radius;
}

/** Can `attacker` target `target` with a basic attack? */
export function isAttackableBy(attacker: { team: Team; id: string }, target: SimHero | undefined): target is SimHero {
  return !!target && !target.dead && target.team !== attacker.team && target.id !== attacker.id;
}

/** Milliseconds between two basic attacks. */
export function attackPeriodMs(hero: SimHero): number {
  return 1000 / Math.max(0.05, hero.stats.attackSpeed);
}

/** Windup of the hero's basic attack at its current attack speed. */
export function attackWindupMs(hero: SimHero): number {
  const period = attackPeriodMs(hero);
  const w = hero.attack.windupMs ?? period * WINDUP_FRACTION;
  return Math.min(w, period * MAX_WINDUP_FRACTION);
}

/** Enemy hero nearest to `point` whose edge is within `radius` of it. Ties → first inserted. */
export function pickEnemyNear(world: World, attacker: SimHero, point: Vec2, radius = BASIC_ATTACK_PICK_RADIUS): SimHero | undefined {
  let best: SimHero | undefined;
  let bestD = Infinity;
  for (const u of world.heroes.values()) {
    if (!isAttackableBy(attacker, u)) continue;
    const d = Math.hypot(u.x - point.x, u.y - point.y) - u.radius;
    if (d <= radius && d < bestD) {
      bestD = d;
      best = u;
    }
  }
  return best;
}

/** Applies one validated `attack` command. Invalid / missing target → no change. */
export function applyAttackCommand(world: World, hero: SimHero, cmd: { targetId?: string; point?: Vec2 }): void {
  let target: SimHero | undefined = cmd.targetId ? world.heroes.get(cmd.targetId) : undefined;
  if (!isAttackableBy(hero, target)) target = cmd.point ? pickEnemyNear(world, hero, cmd.point) : undefined;
  if (!target) return;
  if (target.id !== hero.attackTargetId) {
    cancelWindup(hero);
    hero.attackTargetId = target.id;
  }
  hero.chasing = true;
}

/** Aborts the current windup; the attack timer is refunded (the attack never happened). */
export function cancelWindup(hero: SimHero): void {
  if (hero.windupEndsAt === 0) return;
  hero.attackReadyAt = hero.windupStart;
  hero.windupEndsAt = 0;
  hero.windupStart = -1;
}

/** stopAttack / death / target lost. */
export function clearAttack(hero: SimHero): void {
  cancelWindup(hero);
  hero.attackTargetId = '';
  hero.chasing = false;
}

export function combatSystem(world: World): void {
  const now = world.timeMs;
  for (const hero of world.heroes.values()) {
    if (hero.dead || !hero.attackTargetId) continue;
    const target = world.heroes.get(hero.attackTargetId);
    if (!isAttackableBy(hero, target)) {
      clearAttack(hero);
      continue;
    }
    const dist = edgeDistance(hero, target);
    const range = hero.stats.attackRange;

    if (hero.windupEndsAt > 0) {
      if (hero.movedByInput || dist > range + ATTACK_LEASH) {
        cancelWindup(hero);
        continue;
      }
      hero.facing = Math.atan2(target.y - hero.y, target.x - hero.x);
      if (now >= hero.windupEndsAt) fire(world, hero, target);
      continue;
    }

    if (hero.movedByInput || dist > range) continue;
    hero.facing = Math.atan2(target.y - hero.y, target.x - hero.x);
    if (now < hero.attackReadyAt) continue;

    // Keep the fractional start so the rate is exact (ready at 1428.6 → nominal start 1428.6, not 1450).
    const start = now - hero.attackReadyAt < TICK_MS ? hero.attackReadyAt : now;
    hero.windupStart = start;
    hero.attackReadyAt = start + attackPeriodMs(hero);
    hero.windupEndsAt = Math.max(start + attackWindupMs(hero), 1e-9);
    hero.attackingAt = now;
    if (now >= hero.windupEndsAt) fire(world, hero, target);
  }
}

/** Windup finished: melee → damage now (applied in the damage step), ranged → homing projectile. */
function fire(world: World, hero: SimHero, target: SimHero): void {
  hero.windupEndsAt = 0;
  hero.windupStart = -1;
  const amount = hero.stats.ad;
  if (!hero.attack.ranged) {
    world.queueDamage({ sourceId: hero.id, targetId: target.id, amount, damageType: 'physical', isBasicAttack: true });
    return;
  }
  const angle = Math.atan2(target.y - hero.y, target.x - hero.x);
  world.addProjectile({
    ownerId: hero.id,
    team: hero.team,
    targetId: target.id,
    x: hero.x + Math.cos(angle) * hero.radius,
    y: hero.y + Math.sin(angle) * hero.radius,
    angle,
    radius: BASIC_PROJECTILE_RADIUS,
    speed: hero.attack.projectileSpeed,
    damage: amount,
    damageType: 'physical',
    fx: hero.attack.fx,
  });
}
