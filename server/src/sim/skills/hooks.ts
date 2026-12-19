/*
 * Passive hooks (ARCHITECTURE §6.5): HeroDef.passive.hooks + SkillDef.hooks (while learned).
 * A hook fires its effects with recipient 'target' = the event's other unit (see HookEvent).
 * Hook effects run with ctx.source = 'passive' (they never fire onSkillHit → no feedback loops).
 */
import { CLASS_TRAITS, type HookEvent, type SkillAction, type SkillSlot } from '@rift/shared';
import type { HookEntry, SimHero, SimUnit, SkillCtx } from '../types';
import { checkCondition, isHero, matchesFilterAlive } from '../units';
import type { World } from '../World';
import { applyEffects, reduceCooldowns } from './effects';

/** Hook list of a hero: passive first, then skill hooks (slot 1..3). */
export function buildHeroHooks(hero: SimHero): HookEntry[] {
  const out: HookEntry[] = [];
  const def = hero.def;
  if (!def) return out;
  const add = (hook: HookEntry['hook'], slot: SkillSlot | 0, sourceId: string) =>
    out.push({ hook, slot, sourceId, count: 0, readyAt: 0, nextTickAt: 0, lastCastId: -1 });
  for (const h of def.passive.hooks ?? []) add(h, 0, def.passive.id);
  for (const s of def.skills) for (const h of s.hooks ?? []) add(h, s.slot, s.id);
  return out;
}

/** Rank used to read Scalars of a hook: the skill rank, or 1 for passives. 0 = inactive. */
export function hookRank(owner: SimUnit, entry: HookEntry): number {
  if (entry.slot === 0) return 1;
  return isHero(owner) ? owner.skillRanks[entry.slot - 1] : 0;
}

export function hookCtx(world: World, owner: SimUnit, entry: HookEntry, target: SimUnit | undefined): SkillCtx {
  let dx = Math.cos(owner.facing);
  let dy = Math.sin(owner.facing);
  if (target && target !== owner) {
    const d = Math.hypot(target.x - owner.x, target.y - owner.y);
    if (d > 1e-6) {
      dx = (target.x - owner.x) / d;
      dy = (target.y - owner.y) / d;
    }
  }
  return {
    casterId: owner.id,
    team: owner.team,
    skillId: entry.sourceId,
    slot: entry.slot,
    rank: Math.max(1, hookRank(owner, entry)),
    dir: { x: dx, y: dy },
    point: target ? { x: target.x, y: target.y } : { x: owner.x, y: owner.y },
    targetId: target?.id ?? '',
    castId: world.nextCastId(),
    source: 'passive',
  };
}

export interface HookResult {
  damageMult: number;
  replaceAttack?: readonly SkillAction[];
  fired: boolean;
}

export interface FireOptions {
  /** onBeforeDamage: kind of the damage. */
  source?: 'basic' | 'skill' | 'dot';
  /** onSkillHit: cast id for oncePerCast. */
  castId?: number;
}

/**
 * Fires every hook of `owner` listening to `event`. Applies counters (everyNth), internal
 * cooldowns, conditions; applies effects; returns multipliers / replacement for the caller.
 */
export function fireHooks(world: World, owner: SimUnit, event: HookEvent, target: SimUnit | undefined, opts: FireOptions = {}): HookResult {
  const res: HookResult = { damageMult: 1, fired: false };
  if (owner.dead || owner.hooks.length === 0) return res;
  const now = world.timeMs;
  for (const entry of owner.hooks) {
    const h = entry.hook;
    if (h.on !== event) continue;
    if (hookRank(owner, entry) <= 0) continue;
    if (event === 'onBeforeDamage') {
      const want = h.source ?? 'any';
      if (want !== 'any' && want !== opts.source) continue;
    }
    if (h.oncePerCast && opts.castId !== undefined && entry.lastCastId === opts.castId) continue;
    if (h.cooldownMs !== undefined && now < entry.readyAt) continue;
    if (!checkCondition(world, h.condition, owner, target ?? owner)) continue;
    if (h.everyNth !== undefined && h.everyNth > 1) {
      entry.count++;
      if (entry.count % h.everyNth !== 0) continue;
    }
    if (h.oncePerCast && opts.castId !== undefined) entry.lastCastId = opts.castId;
    if (h.cooldownMs !== undefined) entry.readyAt = now + h.cooldownMs;
    res.fired = true;
    if (h.damageMult !== undefined) res.damageMult *= h.damageMult;
    if (h.damagePerMarkStack && target) {
      const { markId, pct } = h.damagePerMarkStack;
      const m = target.marks.find((x) => x.markId === markId && x.sourceId === owner.id);
      if (m) res.damageMult *= 1 + pct * m.stacks;
    }
    if (h.replaceAttack && !res.replaceAttack) res.replaceAttack = h.replaceAttack;
    if (h.effects && h.effects.length > 0) applyEffects(world, h.effects, hookCtx(world, owner, entry, target), target ?? owner);
  }
  return res;
}

/** onSkillHit hooks + mage class trait (−0.5s other cooldowns once per cast on hero hit). */
export function fireSkillHit(world: World, caster: SimUnit, target: SimUnit, ctx: SkillCtx): void {
  if (caster.hooks.length > 0) fireHooks(world, caster, 'onSkillHit', target, { castId: ctx.castId });
  if (isHero(caster) && caster.heroClass === 'mage' && isHero(target) && target.team !== caster.team && ctx.slot !== 0) {
    if (caster.mageTraitCastId === ctx.castId) return;
    caster.mageTraitCastId = ctx.castId;
    const others = ([1, 2, 3] as SkillSlot[]).filter((s) => s !== ctx.slot);
    reduceCooldowns(world, caster, others, CLASS_TRAITS.mage.skillHitCdReduceMs, false);
  }
}

/** onUnitDeathNearby for every living unit with such hooks. */
export function fireDeathNearby(world: World, dead: SimUnit): void {
  for (const owner of world.allUnits()) {
    if (owner.dead || owner === dead || owner.hooks.length === 0) continue;
    for (const entry of owner.hooks) {
      const h = entry.hook;
      if (h.on !== 'onUnitDeathNearby' || hookRank(owner, entry) <= 0) continue;
      if (h.radius !== undefined && Math.hypot(dead.x - owner.x, dead.y - owner.y) > h.radius) continue;
      if (h.unitFilter && !matchesFilterAlive(owner.id, owner.team, dead, h.unitFilter)) continue;
      if (h.cooldownMs !== undefined && world.timeMs < entry.readyAt) continue;
      if (!checkCondition(world, h.condition, owner, dead)) continue;
      if (h.everyNth !== undefined && h.everyNth > 1 && ++entry.count % h.everyNth !== 0) continue;
      if (h.cooldownMs !== undefined) entry.readyAt = world.timeMs + h.cooldownMs;
      applyEffects(world, h.effects, hookCtx(world, owner, entry, dead), dead);
    }
  }
}

/** onTick hooks (status system): every intervalMs (default one tick). */
export function fireTickHooks(world: World, owner: SimUnit): void {
  const now = world.timeMs;
  for (const entry of owner.hooks) {
    const h = entry.hook;
    if (h.on !== 'onTick' || hookRank(owner, entry) <= 0) continue;
    if (now < entry.nextTickAt) continue;
    entry.nextTickAt = now + Math.max(1, h.intervalMs ?? 50);
    if (h.cooldownMs !== undefined && now < entry.readyAt) continue;
    if (!checkCondition(world, h.condition, owner, owner)) continue;
    if (h.cooldownMs !== undefined) entry.readyAt = now + h.cooldownMs;
    applyEffects(world, h.effects, hookCtx(world, owner, entry, owner), owner);
  }
}
