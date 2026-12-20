/*
 * System 7 – combat (basic attacks). GAME_DESIGN §3:
 *  - `attack {targetId}` locks an enemy; `attack {point}` locks the enemy nearest `point`
 *    within BASIC_ATTACK_PICK_RADIUS; `stopAttack` releases the lock. Only enemies the hero's team
 *    sees can be locked (fog / bush / stealth, World vision); the lock drops when the target hides.
 *  - Range is measured edge to edge (center distance − both radii).
 *  - Out of range → the movement system walks toward the target (auto-approach, no pathfinding).
 *  - In range and not moving by WASD → attack timer: windup (~30% of the period), then the
 *    melee hit is queued / the homing projectile is fired. WASD movement during windup cancels it.
 *
 * Attack timing keeps the nominal start time (fractional ticks) so the long-run rate equals
 * attackSpeed exactly despite the 50 ms tick.
 */
import { BASIC_ATTACK_PICK_RADIUS, TICK_MS, type Team, type Vec2 } from '@rift/shared';
import { dealDamage } from '../skills/effects';
import { fireHooks } from '../skills/hooks';
import { startScript } from '../skills/runner';
import type { SimHero, SimUnit, SkillCtx } from '../types';
import { canAttack, isTargetableBy, statusOf } from '../units';
import {
  ATTACK_CHASE_MAX_MS,
  ATTACK_HOLD_MS,
  ATTACK_LEASH,
  BASIC_PROJECTILE_RADIUS,
  MAX_WINDUP_FRACTION,
  WINDUP_FRACTION,
} from '../tuning';
import type { World } from '../World';

/** Edge-to-edge distance between two circles (negative when overlapping). */
export function edgeDistance(a: { x: number; y: number; radius: number }, b: { x: number; y: number; radius: number }): number {
  return Math.hypot(b.x - a.x, b.y - a.y) - a.radius - b.radius;
}

/**
 * Can `attacker` target `target` with a basic attack? Alive enemy, not untargetable, not stealthed,
 * and visible to the attacker's team (World vision: fog, bush) – the fog cheat guard for players and
 * the same rule for bots. A taunted hero may always attack its taunter.
 */
export function isAttackableBy(world: World, attacker: SimUnit & { team: Team }, target: SimUnit | undefined): target is SimUnit {
  if (!target || target.team === attacker.team || target.id === attacker.id || !isTargetableBy(attacker.team, target)) return false;
  if (world.vision.canSeeUnit(attacker.team, target)) return true;
  const taunt = statusOf(attacker, 'taunt');
  return !!taunt && taunt.sourceId === target.id;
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

/** Enemy unit nearest to `point` whose edge is within `radius` of it. Ties → first inserted (heroes first). */
export function pickEnemyNear(world: World, attacker: SimHero, point: Vec2, radius = BASIC_ATTACK_PICK_RADIUS): SimUnit | undefined {
  let best: SimUnit | undefined;
  let bestD = Infinity;
  for (const u of world.allUnits()) {
    if (!isAttackableBy(world, attacker, u)) continue;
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
  let target: SimUnit | undefined = cmd.targetId ? world.getUnit(cmd.targetId) : undefined;
  if (!isAttackableBy(world, hero, target)) target = cmd.point ? pickEnemyNear(world, hero, cmd.point) : undefined;
  if (!target) return;
  if (target.id !== hero.attackTargetId) {
    cancelWindup(hero);
    hero.attackTargetId = target.id;
  }
  hero.chasing = true;
  hero.lastAttackCmdAt = world.timeMs;
}

/**
 * Attack lock rules (GAME_DESIGN §3):
 *  - held (attack command within ATTACK_HOLD_MS): keep the lock and chase;
 *  - single click: chase until in range or ATTACK_CHASE_MAX_MS, then fight in place;
 *  - released: the lock ends as soon as the target is out of range (walking away ends the fight).
 * Taunt overrides all of this (status system re-applies the lock every tick).
 * Returns false when the lock was dropped.
 */
function keepLock(world: World, hero: SimHero, dist: number, range: number): boolean {
  if (statusOf(hero, 'taunt')) return true;
  const sinceCmd = world.timeMs - hero.lastAttackCmdAt;
  const held = sinceCmd <= ATTACK_HOLD_MS;
  if (dist <= range) {
    if (!held) hero.chasing = false;
    return true;
  }
  if (held) return true;
  if (hero.chasing && sinceCmd <= ATTACK_CHASE_MAX_MS) return true;
  clearAttack(hero);
  return false;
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
    if (!canAttack(hero)) {
      cancelWindup(hero);
      continue;
    }
    const target = world.getUnit(hero.attackTargetId);
    if (!isAttackableBy(world, hero, target)) {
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

    if (!keepLock(world, hero, dist, range)) continue;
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

/**
 * Windup finished: onBasicAttack hooks (damageMult / replaceAttack), then melee → damage now
 * (applied in the damage step), ranged → homing projectile. Attacking breaks stealth.
 */
function fire(world: World, hero: SimHero, target: SimUnit): void {
  hero.windupEndsAt = 0;
  hero.windupStart = -1;
  if (hero.statuses.length) hero.statuses = hero.statuses.filter((s) => s.type !== 'stealth');
  const hook = hero.hooks.length ? fireHooks(world, hero, 'onBasicAttack', target) : { damageMult: 1 };
  const angle = Math.atan2(target.y - hero.y, target.x - hero.x);
  if ('replaceAttack' in hook && hook.replaceAttack) {
    const ctx: SkillCtx = {
      casterId: hero.id,
      team: hero.team,
      skillId: hero.def?.passive.id ?? '',
      slot: 0,
      rank: 1,
      dir: { x: Math.cos(angle), y: Math.sin(angle) },
      point: { x: target.x, y: target.y },
      targetId: target.id,
      castId: world.nextCastId(),
      source: 'basic',
    };
    startScript(world, hook.replaceAttack, ctx);
    return;
  }
  const amount = hero.stats.ad * hook.damageMult;
  if (!hero.attack.ranged) {
    dealDamage(world, hero, target, amount, 'physical', { basic: true, kind: 'basic' });
    return;
  }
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
