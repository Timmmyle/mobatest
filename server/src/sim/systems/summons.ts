/*
 * Summons (EffectDef 'summon', SummonDef in HeroDef.summons). Minimal AI (part of system 4):
 *  - ai 'attackNearest': attack the nearest enemy within SUMMON_LEASH of the owner (walk to it,
 *    basic attack at its attack speed: melee = damage after windup, ranged = homing projectile),
 *    else follow the owner; ai 'none': stand still. Only enemies the summon's team sees (World vision)
 *    are acquired / kept; taunt ignores vision.
 *  - expire after durationMs (removed silently), die like any unit (death event, unitKind 'summon').
 */
import { TICK_MS, moveCircle, scalarAt, type EffectDef } from '@rift/shared';
import { pushOutOfObstacles } from '../obstacles';
import { dealDamage } from '../skills/effects';
import { BASIC_PROJECTILE_RADIUS, BASIC_PROJECTILE_SPEED, SUMMON_FOLLOW_DISTANCE, SUMMON_LEASH } from '../tuning';
import type { SimSummon, SimUnit, SkillCtx } from '../types';
import { canAttack, canChase, canMove, isTargetableBy, newUnitFields, tauntSourceOf } from '../units';
import type { World } from '../World';

export function spawnSummons(world: World, caster: SimUnit | undefined, recipient: SimUnit, e: Extract<EffectDef, { type: 'summon' }>, ctx: SkillCtx): void {
  if (!caster) return;
  const owner = caster.kind === 'summon' ? world.getUnit((caster as SimSummon).ownerId) ?? caster : caster;
  const ownerDef = owner.kind === 'hero' ? (owner as import('../types').SimHero).def : null;
  const def = ownerDef?.summons?.find((s) => s.id === e.summonId);
  if (!def) {
    world.warnOnce(`summon '${e.summonId}' not found in the caster's HeroDef.summons`);
    return;
  }
  const at = e.at === 'caster' ? caster : e.at === 'target' ? recipient : ctx.point;
  const now = world.timeMs;
  const dur = scalarAt(e.durationMs, ctx.rank);
  for (let i = 0; i < e.count; i++) {
    const ang = e.count > 1 ? (i / e.count) * Math.PI * 2 : 0;
    const off = e.count > 1 ? def.collisionRadius * 2 : 0;
    const p = moveCircle(world.grid, { x: at.x, y: at.y }, Math.cos(ang) * off, Math.sin(ang) * off, def.collisionRadius);
    const s: SimSummon = {
      ...newUnitFields(),
      id: world.nextEntityIdFor('u'),
      kind: 'summon',
      team: owner.team as import('@rift/shared').Team,
      defId: def.id,
      x: p.x,
      y: p.y,
      facing: owner.facing,
      radius: def.collisionRadius,
      level: owner.level,
      stats: { ...def.stats },
      baseStats: { ...def.stats },
      hp: def.stats.maxHp,
      dead: false,
      ownerId: owner.id,
      def,
      attack: {
        ranged: def.basicAttack.type === 'ranged',
        projectileSpeed: def.basicAttack.projectileSpeed ?? BASIC_PROJECTILE_SPEED,
        windupMs: def.basicAttack.windupMs,
        fx: `summon_${def.id}`,
      },
      expiresAt: now + dur,
      targetId: '',
      attackReadyAt: now,
      windupEndsAt: 0,
      attackingAt: 0,
    };
    world.summons.set(s.id, s);
  }
}

function nearestEnemy(world: World, s: SimSummon, owner: SimUnit): SimUnit | undefined {
  let best: SimUnit | undefined;
  let bestD = Infinity;
  for (const u of world.allUnits()) {
    // neutral monsters are only fought when the owner starts it (not by the summon on its own)
    if (u.team === s.team || u.team === 'neutral' || !isTargetableBy(s.team, u) || !world.vision.canSeeUnit(s.team, u)) continue;
    if (Math.hypot(u.x - owner.x, u.y - owner.y) > SUMMON_LEASH) continue;
    const d = Math.hypot(u.x - s.x, u.y - s.y);
    if (d < bestD) {
      bestD = d;
      best = u;
    }
  }
  return best;
}

function walkToward(world: World, s: SimSummon, x: number, y: number, stopAt: number, chase = false): void {
  if (!(chase ? canChase(s) : canMove(s))) return;
  const dx = x - s.x;
  const dy = y - s.y;
  const d = Math.hypot(dx, dy);
  if (d <= stopAt) return;
  const step = Math.min((s.stats.moveSpeed * TICK_MS) / 1000, d - stopAt);
  let p = moveCircle(world.grid, s, (dx / d) * step, (dy / d) * step, s.radius);
  if (world.obstacles.length) p = pushOutOfObstacles(world.grid, p.x, p.y, s.radius, world.obstacles);
  s.x = p.x;
  s.y = p.y;
  s.facing = Math.atan2(dy, dx);
  s.lastMovedAt = world.timeMs;
}

/** Expiry, target choice, movement and attacks of every summon. */
export function summonSystem(world: World): void {
  if (world.summons.size === 0) return;
  const now = world.timeMs;
  for (const s of [...world.summons.values()]) {
    if (s.dead) continue;
    const owner = world.getUnit(s.ownerId);
    if (now >= s.expiresAt || !owner) {
      world.summons.delete(s.id);
      continue;
    }
    if (s.motion || s.def.ai === 'none') continue;
    let target = s.targetId ? world.getUnit(s.targetId) : undefined;
    const taunter = tauntSourceOf(world, s);
    if (taunter && taunter.team !== s.team && isTargetableBy(s.team, taunter)) {
      if (s.targetId !== taunter.id) s.windupEndsAt = 0;
      target = taunter;
      s.targetId = taunter.id;
    } else if (!target || target.team === s.team || !isTargetableBy(s.team, target) || !world.vision.canSeeUnit(s.team, target) || Math.hypot(target.x - owner.x, target.y - owner.y) > SUMMON_LEASH) {
      target = owner.dead ? undefined : nearestEnemy(world, s, owner);
      s.targetId = target?.id ?? '';
      s.windupEndsAt = 0;
    }
    if (!target) {
      if (!owner.dead) walkToward(world, s, owner.x, owner.y, SUMMON_FOLLOW_DISTANCE);
      continue;
    }
    const edge = Math.hypot(target.x - s.x, target.y - s.y) - s.radius - target.radius;
    if (edge > s.stats.attackRange) {
      s.windupEndsAt = 0;
      walkToward(world, s, target.x, target.y, s.radius + target.radius + s.stats.attackRange - 1, true);
      continue;
    }
    s.facing = Math.atan2(target.y - s.y, target.x - s.x);
    if (!canAttack(s)) {
      s.windupEndsAt = 0;
      continue;
    }
    if (s.windupEndsAt === 0) {
      if (now < s.attackReadyAt) continue;
      s.attackReadyAt = now + 1000 / Math.max(0.05, s.stats.attackSpeed);
      s.windupEndsAt = now + (s.attack.windupMs ?? 0);
      s.attackingAt = now;
    }
    if (now >= s.windupEndsAt) {
      s.windupEndsAt = 0;
      if (s.attack.ranged) {
        const angle = Math.atan2(target.y - s.y, target.x - s.x);
        world.addProjectile({
          ownerId: s.id,
          team: s.team,
          targetId: target.id,
          x: s.x,
          y: s.y,
          angle,
          radius: BASIC_PROJECTILE_RADIUS,
          speed: s.attack.projectileSpeed,
          damage: s.stats.ad,
          damageType: 'physical',
          fx: s.attack.fx,
        });
      } else {
        dealDamage(world, s, target, s.stats.ad, 'physical', { basic: true, kind: 'basic' });
      }
    }
  }
}
