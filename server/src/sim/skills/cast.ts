/*
 * System 5 – skills. Validates queued casts (ARCHITECTURE §6.6), handles cast time, channels and
 * paused scripts. Also levelSkill (applied by the input system).
 *
 * Cast validation order: dead → notLearned → cooldown → stunned (stun/airborne/knockback/pull/taunt)
 * → silenced → rooted (skills whose top-level actions contain dash/blink/leapToTarget) → busy
 * (cast time / channel / dash in progress) → target (unit skills: none near the cursor or beyond castRange → noTarget).
Taunt reports 'stunned'.
 * A failed cast sends castFailed to the caster only and does not start the cooldown.
 * Cooldown starts on success (before castTimeMs); CC during the cast time cancels the cast,
 * the cooldown is still spent.
 */
import {
  UNIT_TARGET_PICK_RADIUS,
  canLevelSkill,
  cooldownAfterCdr,
  scalarAt,
  type CastFailReason,
  type SkillAction,
  type SkillDef,
  type SkillSlot,
  type TargetFilter,
  type Vec2,
} from '@rift/shared';
import { cancelWindup } from '../systems/combat';
import type { QueuedCast, SimHero, SimUnit, SkillCtx } from '../types';
import { HARD_CC, INTERRUPT_CC, hasAnyStatus, hasStatus, isBusy, isTargetableBy, matchesFilter } from '../units';
import type { World } from '../World';
import { interruptChannel, processChannel, runScript, startScript } from './runner';

const MOBILITY: readonly SkillAction['kind'][] = ['dash', 'blink', 'leapToTarget'];

/** Skill def of a hero slot, if the hero has a HeroDef. */
export function skillOf(hero: SimHero, slot: SkillSlot): SkillDef | undefined {
  return hero.def?.skills[slot - 1];
}

/** Applies a levelSkill command. Returns true when the rank went up. */
export function levelSkill(hero: SimHero, slot: SkillSlot): boolean {
  if (!skillOf(hero, slot)) return false;
  const rank = hero.skillRanks[slot - 1];
  if (!canLevelSkill(slot, rank, hero.level, hero.skillPoints)) return false;
  hero.skillRanks[slot - 1] = rank + 1;
  hero.skillPoints--;
  return true;
}

function fail(world: World, hero: SimHero, slot: SkillSlot, reason: CastFailReason): void {
  world.emit({ type: 'castFailed', data: { slot, reason }, onlyTo: hero.id });
}

/** Filter used to pick the target of a 'unit' skill: first `target` block, else enemies. */
function unitFilterOf(skill: SkillDef): TargetFilter {
  for (const a of skill.actions) if (a.kind === 'target') return a.filter;
  return { team: 'enemy' };
}

/**
 * Resolves the target of a unit-targeted skill: targetId if valid, else nearest to the cursor within
 * the pick radius. Only units the caster's team sees (World vision: fog / bush) – fog cheat guard.
 */
function pickTarget(world: World, hero: SimHero, filter: TargetFilter, cast: QueuedCast): SimUnit | undefined {
  const ok = (u: SimUnit | undefined): u is SimUnit =>
    !!u && matchesFilter(hero.id, hero.team, u, filter) && isTargetableBy(hero.team, u) && world.vision.canSeeUnit(hero.team, u);
  if (cast.targetId) {
    const u = world.getUnit(cast.targetId);
    if (ok(u)) return u;
  }
  let best: SimUnit | undefined;
  let bestD = Infinity;
  for (const u of world.allUnits()) {
    if (!ok(u)) continue;
    const d = Math.hypot(u.x - cast.point.x, u.y - cast.point.y) - u.radius;
    if (d <= UNIT_TARGET_PICK_RADIUS && d < bestD) {
      bestD = d;
      best = u;
    }
  }
  return best;
}

/** Validates and starts one cast. */
export function tryCast(world: World, hero: SimHero, cast: QueuedCast): void {
  const { slot } = cast;
  const now = world.timeMs;
  const skill = skillOf(hero, slot);
  const rank = hero.skillRanks[slot - 1];
  if (hero.dead) return fail(world, hero, slot, 'dead');
  if (!skill || rank <= 0) return fail(world, hero, slot, 'notLearned');
  if (now < hero.cooldownEnds[slot - 1]) return fail(world, hero, slot, 'cooldown');
  if (hasAnyStatus(hero, HARD_CC) || hasStatus(hero, 'taunt')) return fail(world, hero, slot, 'stunned');
  if (hasStatus(hero, 'silence')) return fail(world, hero, slot, 'silenced');
  if (hasStatus(hero, 'root') && skill.actions.some((a) => MOBILITY.includes(a.kind))) return fail(world, hero, slot, 'rooted');
  if (isBusy(hero)) return fail(world, hero, slot, 'busy');

  // aim
  let dx = cast.point.x - hero.x;
  let dy = cast.point.y - hero.y;
  let d = Math.hypot(dx, dy);
  if (d < 1e-6) {
    dx = Math.cos(hero.facing);
    dy = Math.sin(hero.facing);
    d = 1;
  }
  const dir = { x: dx / d, y: dy / d };
  const reach = Math.min(Math.hypot(cast.point.x - hero.x, cast.point.y - hero.y), skill.castRange);
  let point: Vec2 = { x: hero.x + dir.x * reach, y: hero.y + dir.y * reach };
  if (skill.targeting === 'self') point = { x: hero.x, y: hero.y };

  let targetId = '';
  if (skill.targeting === 'unit') {
    const target = pickTarget(world, hero, unitFilterOf(skill), cast);
    if (!target) return fail(world, hero, slot, 'noTarget');
    const edge = Math.hypot(target.x - hero.x, target.y - hero.y) - target.radius - hero.radius;
    if (edge > skill.castRange) return fail(world, hero, slot, 'noTarget');
    targetId = target.id;
    const td = Math.hypot(target.x - hero.x, target.y - hero.y);
    if (td > 1e-6) {
      dir.x = (target.x - hero.x) / td;
      dir.y = (target.y - hero.y) / td;
    }
    point = { x: target.x, y: target.y };
  }

  // success
  hero.cooldownEnds[slot - 1] = now + cooldownAfterCdr(scalarAt(skill.cooldownMs, rank), hero.stats.cdr);
  cancelWindup(hero);
  hero.recall = null; // casting cancels recall (B)
  hero.statuses = hero.statuses.filter((s) => s.type !== 'stealth');
  hero.facing = Math.atan2(dir.y, dir.x);
  const ctx: SkillCtx = {
    casterId: hero.id,
    team: hero.team,
    skillId: skill.id,
    slot,
    rank,
    dir,
    point,
    targetId,
    castId: world.nextCastId(),
    source: 'skill',
  };
  const castTime = skill.castTimeMs ?? 0;
  if (castTime > 0) {
    hero.casting = { skill, slot, ctx, endsAt: now + castTime };
    return;
  }
  startScript(world, skill.actions, ctx);
}

/** Cancels cast time / channel / scripted motion (death, hard CC). */
export function interruptHero(world: World, hero: SimHero): void {
  hero.casting = null;
  interruptChannel(world, hero);
}

export function skillsSystem(world: World): void {
  const now = world.timeMs;
  for (const hero of world.heroes.values()) {
    // casts queued this tick
    if (hero.castQueue.length > 0) {
      for (const c of hero.castQueue) tryCast(world, hero, c);
      hero.castQueue.length = 0;
    }
    // cast time
    if (hero.casting) {
      if (hero.dead || hasAnyStatus(hero, INTERRUPT_CC)) hero.casting = null;
      else if (now >= hero.casting.endsAt) {
        const c = hero.casting;
        hero.casting = null;
        startScript(world, c.skill.actions, c.ctx);
      }
    }
    // channel
    const ch = hero.channel;
    if (ch && ch.startedAt < now) {
      const by = ch.action.interruptedBy ?? ['cc'];
      const interrupted =
        hero.dead ||
        (by.includes('cc') && hasAnyStatus(hero, INTERRUPT_CC)) ||
        (by.includes('move') && hero.pressedMove) ||
        (by.includes('damage') && hero.lastDamagedAt >= ch.startedAt);
      if (interrupted) interruptChannel(world, hero);
      else processChannel(world, hero);
    }
  }
  // paused scripts (delay)
  if (world.scripts.length > 0) {
    for (const s of world.scripts) {
      if (!s.done && !s.blocked && s.waitUntil <= now) runScript(world, s);
    }
    world.scripts = world.scripts.filter((s) => !s.done);
  }
}
