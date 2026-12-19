/*
 * Unit helpers shared by every system: lookup, status queries, filters and conditions.
 */
import type { Condition, StatusType, TargetFilter, Team, UnitKind } from '@rift/shared';
import type { SimHero, SimUnit } from './types';
import type { World } from './World';

/** Statuses that stop movement, attacks and casts. */
export const HARD_CC: readonly StatusType[] = ['stun', 'airborne', 'knockback', 'pull'];
/** Statuses that interrupt channels / cast times (interruptedBy 'cc'). Root and slow do not. */
export const INTERRUPT_CC: readonly StatusType[] = ['stun', 'airborne', 'knockback', 'pull', 'silence', 'taunt'];
/** Default skill filter kinds: everything except structures. */
const STRUCTURES: readonly UnitKind[] = ['tower', 'nexus'];

export function isHero(u: SimUnit | undefined): u is SimHero {
  return !!u && u.kind === 'hero';
}

export function hasStatus(u: SimUnit, type: StatusType): boolean {
  for (const s of u.statuses) if (s.type === type) return true;
  return false;
}

export function hasAnyStatus(u: SimUnit, types: readonly StatusType[]): boolean {
  for (const s of u.statuses) if (types.includes(s.type)) return true;
  return false;
}

export function statusOf(u: SimUnit, type: StatusType): SimUnit['statuses'][number] | undefined {
  for (const s of u.statuses) if (s.type === type) return s;
  return undefined;
}

export function isUntargetable(u: SimUnit): boolean {
  return hasStatus(u, 'untargetable') || !!u.motion?.untargetable;
}

export function isStealthed(u: SimUnit): boolean {
  return hasStatus(u, 'stealth');
}

/** Can be selected / locked by an enemy of `team` (basic attacks, unit-targeted skills). */
export function isTargetableBy(team: Team | 'neutral', u: SimUnit | undefined): u is SimUnit {
  if (!u || u.dead || isUntargetable(u)) return false;
  if (u.team !== team && isStealthed(u)) return false;
  return true;
}

/** Unit is busy with a skill (cast time, channel, scripted dash/leap). */
export function isBusy(u: SimUnit): boolean {
  if (u.motion && (u.motion.kind === 'dash' || u.motion.kind === 'leap')) return true;
  if (isHero(u)) return !!u.casting || !!u.channel;
  return false;
}

/** WASD movement allowed. */
export function canMove(u: SimUnit): boolean {
  if (u.dead || u.motion) return false;
  if (hasAnyStatus(u, HARD_CC) || hasStatus(u, 'root') || hasStatus(u, 'taunt')) return false;
  if (isHero(u)) {
    if (u.casting) return false;
    if (u.channel && u.channel.action.rootSelf !== false) return false;
  }
  return true;
}

/** Auto-approach (walking to the attack target) allowed. Taunt forces it. */
export function canApproach(u: SimUnit): boolean {
  if (u.dead || u.motion) return false;
  if (hasAnyStatus(u, HARD_CC) || hasStatus(u, 'root')) return false;
  if (isHero(u) && (u.casting || u.channel)) return false;
  return true;
}

/** Walking toward an attack target allowed: free movement, or a taunted unit chasing its taunter (npc AIs). */
export function canChase(u: SimUnit): boolean {
  return canMove(u) || (hasStatus(u, 'taunt') && canApproach(u));
}

/** Basic attacks allowed. */
export function canAttack(u: SimUnit): boolean {
  if (u.dead || u.motion) return false;
  if (hasAnyStatus(u, HARD_CC)) return false;
  if (isHero(u) && (u.casting || u.channel)) return false;
  return true;
}

/** Does `u` pass a shape/zone/hook filter from the point of view of (casterId, team)? Dead/untargetable never pass. */
export function matchesFilter(casterId: string, team: Team | 'neutral', u: SimUnit, filter: TargetFilter): boolean {
  if (u.dead || isUntargetable(u)) return false;
  return matchesFilterAlive(casterId, team, u, filter);
}

/** Same as matchesFilter but ignores alive/untargetable (death triggers). */
export function matchesFilterAlive(casterId: string, team: Team | 'neutral', u: SimUnit, filter: TargetFilter): boolean {
  const self = u.id === casterId;
  switch (filter.team) {
    case 'self':
      if (!self) return false;
      break;
    case 'enemy':
      if (self || u.team === team) return false;
      break;
    case 'ally':
      if (u.team !== team || (self && !filter.includeSelf)) return false;
      break;
    case 'any':
      if (self && !filter.includeSelf) return false;
      break;
  }
  if (filter.kinds) return filter.kinds.includes(u.kind);
  return !STRUCTURES.includes(u.kind);
}

/** Taunt source of `u` while it is alive (forced attack target), else undefined. */
export function tauntSourceOf(world: World, u: SimUnit): SimUnit | undefined {
  const t = statusOf(u, 'taunt');
  if (!t) return undefined;
  const src = world.getUnit(t.sourceId);
  return src && !src.dead ? src : undefined;
}

/** Evaluates a Condition. `caster` = effect owner, `target` = recipient. */
export function checkCondition(world: World, cond: Condition | undefined, caster: SimUnit | undefined, target: SimUnit | undefined): boolean {
  if (!cond) return true;
  const now = world.timeMs;
  if (cond.targetHpBelowPct !== undefined && (!target || target.hp >= target.stats.maxHp * cond.targetHpBelowPct)) return false;
  if (cond.casterHpBelowPct !== undefined && (!caster || caster.hp >= caster.stats.maxHp * cond.casterHpBelowPct)) return false;
  if (cond.fromBehind) {
    if (!caster || !target) return false;
    const fx = Math.cos(target.facing);
    const fy = Math.sin(target.facing);
    if ((caster.x - target.x) * fx + (caster.y - target.y) * fy >= 0) return false;
  }
  if (cond.targetKinds && (!target || !cond.targetKinds.includes(target.kind))) return false;
  if (cond.targetHasMark !== undefined && (!target || !target.marks.some((m) => m.markId === cond.targetHasMark))) return false;
  if (cond.targetHasStatus !== undefined && (!target || !hasStatus(target, cond.targetHasStatus))) return false;
  if (cond.casterInBush !== undefined && (!caster || caster.inBush !== cond.casterInBush)) return false;
  if (cond.casterInJungle !== undefined && (!caster || caster.inJungle !== cond.casterInJungle)) return false;
  if (cond.casterStationaryMs !== undefined && (!caster || now - caster.lastMovedAt < cond.casterStationaryMs)) return false;
  if (cond.casterOutOfCombatMs !== undefined && (!caster || now - caster.lastCombatAt < cond.casterOutOfCombatMs)) return false;
  if (cond.casterNotDamagedMs !== undefined && (!caster || now - caster.lastDamagedAt < cond.casterNotDamagedMs)) return false;
  if (cond.anyOf && cond.anyOf.length > 0 && !cond.anyOf.some((c) => checkCondition(world, c, caster, target))) return false;
  return true;
}

/** Fresh common unit fields. */
export function newUnitFields(): Pick<
  SimUnit,
  | 'statuses'
  | 'shields'
  | 'buffs'
  | 'dots'
  | 'marks'
  | 'motion'
  | 'lastMovedAt'
  | 'lastCombatAt'
  | 'lastDamagedAt'
  | 'auraMods'
  | 'hooks'
  | 'inBush'
  | 'inJungle'
  | 'computedStats'
  | 'invulnerable'
  | 'timedPassives'
> {
  return {
    statuses: [],
    shields: [],
    buffs: [],
    dots: [],
    marks: [],
    motion: null,
    lastMovedAt: 0,
    lastCombatAt: -1e9,
    lastDamagedAt: -1e9,
    auraMods: [],
    hooks: [],
    inBush: false,
    inJungle: false,
    computedStats: null,
    invulnerable: false,
    timedPassives: [],
  };
}

export function totalShield(u: SimUnit): number {
  let s = 0;
  for (const sh of u.shields) s += sh.amount;
  return s;
}
