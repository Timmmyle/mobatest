/*
 * EffectDef executor (ARCHITECTURE §6.4): damage, heal, shield, status, dot, buff, mark, cooldown,
 * summon, custom. Effects happen to ONE unit (the recipient after `to` is resolved).
 *
 * Damage is queued (applied by the damage system, step 10) but its post-mitigation amount is
 * estimated right away so `lastDamagePct` (drain) can be resolved in the same effect list.
 */
import {
  BASIC_HIT_SLOW,
  BASIC_HIT_SLOW_MS,
  CC_STATUSES,
  CLASS_TRAITS,
  ccDuration,
  scalarAt,
  type DamageType,
  type EffectDef,
  type Recipient,
  type SkillSlot,
  type StatusType,
  type ValueDef,
  type Vec2,
  mitigate,
} from '@rift/shared';
import { customEffects } from '../custom';
import { KNOCKBACK_SPEED, PULL_SPEED } from '../tuning';
import type { Motion, SimHero, SimSummon, SimUnit, SkillCtx } from '../types';
import { checkCondition, isHero, isUntargetable } from '../units';
import type { World } from '../World';
import { fireHooks, fireSkillHit } from './hooks';
import { setMotion } from './motion';
import { spawnSummons } from '../systems/summons';

/** Extra values available while resolving a ValueDef. */
export interface EffectExtra {
  /** Post-mitigation damage of the previous damage effect in the same list. */
  lastDamage?: number;
  /** Units hit by the enclosing shape (onCaster). */
  perHit?: number;
  /** Damage recorded by a trackDamage mark (onExpire). */
  tracked?: number;
  /** Center of the shape that hit (status origin 'center'). */
  center?: Vec2;
  /** Status/buff key override + forced duration (zone whileInside). */
  whileInsideKey?: string;
  whileInsideUntil?: number;
}

const ZERO_STATS = { ad: 0, ap: 0, maxHp: 0 };

/** Sum of a ValueDef. `recipient` = the unit receiving the effect. */
export function computeValue(v: ValueDef, rank: number, caster: SimUnit | undefined, recipient: SimUnit | undefined, extra: EffectExtra = {}): number {
  const s = (x: ValueDef[keyof ValueDef]) => (x === undefined ? 0 : scalarAt(x, rank));
  const cs = caster ? caster.stats : ZERO_STATS;
  let total = s(v.base);
  if (v.adRatio !== undefined) total += s(v.adRatio) * cs.ad;
  if (v.apRatio !== undefined) total += s(v.apRatio) * cs.ap;
  if (caster) {
    if (v.casterMaxHpPct !== undefined) total += s(v.casterMaxHpPct) * caster.stats.maxHp;
    if (v.casterMissingHpPct !== undefined) total += s(v.casterMissingHpPct) * Math.max(0, caster.stats.maxHp - caster.hp);
  }
  if (recipient) {
    if (v.targetMaxHpPct !== undefined) total += s(v.targetMaxHpPct) * recipient.stats.maxHp;
    if (v.targetMissingHpPct !== undefined) total += s(v.targetMissingHpPct) * Math.max(0, recipient.stats.maxHp - recipient.hp);
    if (v.targetCurrentHpPct !== undefined) total += s(v.targetCurrentHpPct) * Math.max(0, recipient.hp);
  }
  if (v.lastDamagePct !== undefined) total += s(v.lastDamagePct) * (extra.lastDamage ?? 0);
  if (v.perHit !== undefined) total += s(v.perHit) * (extra.perHit ?? 0);
  if (v.trackedDamagePct !== undefined) total += s(v.trackedDamagePct) * (extra.tracked ?? 0);
  return Math.max(0, total);
}

function resolveRecipient(world: World, to: Recipient | undefined, caster: SimUnit | undefined, target: SimUnit | undefined): SimUnit | undefined {
  if (to === undefined || to === 'target') return target;
  if (to === 'caster') return caster;
  if (!caster) return undefined;
  const { radius, excludeSelf } = to.nearestAlly;
  let best: SimUnit | undefined;
  let bestD = Infinity;
  for (const h of world.heroes.values()) {
    if (h.dead || h.team !== caster.team) continue;
    if (excludeSelf && h.id === caster.id) continue;
    const d = Math.hypot(h.x - caster.x, h.y - caster.y);
    if (d <= radius && d < bestD) {
      bestD = d;
      best = h;
    }
  }
  return best;
}

/** Applies an effect list in order (lastDamagePct chains through it). */
export function applyEffects(world: World, effects: readonly EffectDef[] | undefined, ctx: SkillCtx, target: SimUnit | undefined, extra: EffectExtra = {}): void {
  if (!effects || effects.length === 0) return;
  let last = extra.lastDamage ?? 0;
  for (const e of effects) {
    const r = applyEffect(world, e, ctx, target, last === (extra.lastDamage ?? 0) ? extra : { ...extra, lastDamage: last });
    if (e.type === 'damage') last = r;
  }
}

/** Applies one effect. Returns the estimated post-mitigation damage for 'damage', else 0. */
export function applyEffect(world: World, e: EffectDef, ctx: SkillCtx, target: SimUnit | undefined, extra: EffectExtra = {}): number {
  const caster = world.getUnit(ctx.casterId);
  if (e.type === 'cooldown') {
    if (!isHero(caster) || !checkCondition(world, e.condition, caster, target)) return 0;
    applyCooldown(world, caster, e, ctx);
    return 0;
  }
  const r = resolveRecipient(world, e.to, caster, target);
  if (!r) return 0;
  if (r.dead && e.type !== 'summon') return 0;
  if (!checkCondition(world, e.condition, caster, r)) return 0;
  const rank = ctx.rank;
  switch (e.type) {
    case 'damage': {
      let raw = computeValue(e.amount, rank, caster, r, extra);
      if (e.multiplierIf) for (const m of e.multiplierIf) if (checkCondition(world, m.condition, caster, r)) raw *= m.multiplier;
      return dealDamage(world, caster, r, raw, e.damageType, { basic: !!e.isBasicAttack, kind: 'skill', ctx });
    }
    case 'heal':
      healUnit(world, r, computeValue(e.amount, rank, caster, r, extra));
      return 0;
    case 'shield': {
      const key = e.key ?? (ctx.skillId || 'shield');
      const amount = computeValue(e.amount, rank, caster, r, extra);
      r.shields = r.shields.filter((s) => s.key !== key);
      if (amount > 0) r.shields.push({ key, amount, endsAt: world.timeMs + scalarAt(e.durationMs, rank), sourceId: ctx.casterId });
      return 0;
    }
    case 'status': {
      // 'aim': push along the skill direction (origin just behind the recipient on the aim line)
      const origin =
        e.origin === 'aim'
          ? { x: r.x - ctx.dir.x, y: r.y - ctx.dir.y }
          : e.origin === 'center' && extra.center
            ? extra.center
            : caster
              ? { x: caster.x, y: caster.y }
              : extra.center;
      applyStatus(world, r, e.status, extra.whileInsideUntil !== undefined ? extra.whileInsideUntil - world.timeMs : scalarAt(e.durationMs, rank), {
        sourceId: ctx.casterId,
        sourceTeam: ctx.team,
        power: e.power === undefined ? 0 : scalarAt(e.power, rank),
        ...(e.distance !== undefined ? { distance: scalarAt(e.distance, rank) } : {}),
        ...(origin ? { origin } : {}),
        dir: ctx.dir,
        key: extra.whileInsideKey ?? '',
        noReduction: extra.whileInsideUntil !== undefined,
      });
      return 0;
    }
    case 'dot': {
      const now = world.timeMs;
      const endsAt = now + scalarAt(e.durationMs, rank);
      const existing = r.dots.find((d) => d.key === e.key && d.sourceId === ctx.casterId);
      if (existing) {
        existing.endsAt = endsAt;
        existing.ctx = ctx;
        existing.effect = e;
      } else {
        r.dots.push({ key: e.key, sourceId: ctx.casterId, damageType: e.damageType, effect: e, ctx, nextAt: now + e.tickMs, endsAt });
      }
      return 0;
    }
    case 'buff': {
      const key = extra.whileInsideKey ?? e.key ?? (ctx.skillId ? `${ctx.skillId}` : 'buff');
      const endsAt = extra.whileInsideUntil ?? world.timeMs + scalarAt(e.durationMs, rank);
      const mods = e.mods.map((m) => ({ stat: m.stat, mode: m.mode, value: scalarAt(m.value, rank) }));
      const maxStacks = Math.max(1, e.maxStacks ?? 1);
      const existing = r.buffs.find((b) => b.key === key);
      if (existing) {
        existing.endsAt = Math.max(existing.endsAt, endsAt);
        existing.mods = mods;
        if (extra.whileInsideKey === undefined) existing.stacks = Math.min(maxStacks, existing.stacks + 1);
        existing.maxStacks = maxStacks;
      } else {
        r.buffs.push({ key, sourceId: ctx.casterId, mods, stacks: 1, maxStacks, endsAt });
      }
      return 0;
    }
    case 'mark':
      applyMark(world, r, e, ctx);
      return 0;
    case 'summon':
      spawnSummons(world, caster, r, e, ctx);
      return 0;
    case 'custom': {
      const fn = customEffects[e.id];
      if (fn) fn(world, e, ctx, r, extra);
      else world.warnOnce(`custom effect '${e.id}' is not registered`);
      return 0;
    }
  }
}

function applyCooldown(world: World, hero: SimHero, e: Extract<EffectDef, { type: 'cooldown' }>, ctx: SkillCtx): void {
  const slots: SkillSlot[] =
    e.slots === 'all' ? [1, 2, 3] : e.slots === 'others' ? ([1, 2, 3] as SkillSlot[]).filter((s) => s !== ctx.slot) : [...e.slots];
  const reduce = e.reduceMs === undefined ? 0 : scalarAt(e.reduceMs, ctx.rank);
  reduceCooldowns(world, hero, slots, reduce, !!e.reset);
}

export function reduceCooldowns(world: World, hero: SimHero, slots: readonly SkillSlot[], reduceMs: number, reset: boolean): void {
  const now = world.timeMs;
  for (const slot of slots) {
    const i = slot - 1;
    if (hero.cooldownEnds[i] <= now) continue;
    hero.cooldownEnds[i] = reset ? now : Math.max(now, hero.cooldownEnds[i] - reduceMs);
  }
}

function applyMark(world: World, r: SimUnit, e: Extract<EffectDef, { type: 'mark' }>, ctx: SkillCtx): void {
  const now = world.timeMs;
  const endsAt = now + scalarAt(e.durationMs, ctx.rank);
  const maxStacks = Math.max(1, e.maxStacks ?? 1);
  if (e.exclusive) {
    for (const u of world.allUnits()) {
      if (u === r) continue;
      if (u.marks.length) u.marks = u.marks.filter((m) => !(m.markId === e.markId && m.sourceId === ctx.casterId));
    }
  }
  let m = r.marks.find((x) => x.markId === e.markId && x.sourceId === ctx.casterId);
  if (m) {
    m.stacks = Math.min(maxStacks, m.stacks + 1);
    m.endsAt = endsAt;
    m.def = e;
    m.ctx = ctx;
  } else {
    m = { markId: e.markId, sourceId: ctx.casterId, stacks: 1, maxStacks, endsAt, trackDamage: !!e.trackDamage, tracked: 0, def: e, ctx };
    r.marks.push(m);
  }
  if (e.atMaxStacks && m.stacks >= maxStacks) {
    const mark = m;
    if (e.atMaxStacks.consume) r.marks = r.marks.filter((x) => x !== mark);
    applyEffects(world, e.atMaxStacks.effects, { ...ctx, source: 'passive' }, r);
  }
}

export interface StatusOptions {
  sourceId: string;
  sourceTeam: string;
  power?: number;
  distance?: number;
  /** Knockback / pull origin point. */
  origin?: Vec2;
  /** Fallback direction for knockback when the unit sits exactly on the origin. */
  dir?: Vec2;
  /** Slow instance key ('' = per source). */
  key?: string;
  /** Skip tenacity (zone whileInside, self statuses). */
  noReduction?: boolean;
}

/** Tenacity: tank class trait (−15% CC duration). */
export function ccReductionOf(u: SimUnit): number {
  if (!isHero(u)) return 0;
  const trait = CLASS_TRAITS[u.heroClass] as { ccReduction?: number };
  return trait.ccReduction ?? 0;
}

/**
 * Adds / refreshes a status (ARCHITECTURE §6.6):
 *  - slow: one instance per source key, the strongest active instance applies (no additive stacking);
 *  - every other type: one instance; duration = longest remaining, power = latest;
 *  - knockback / pull: forced movement (Motion), the status lasts while the unit is moved;
 *  - enemy CC is shortened by the tank trait (ccDuration).
 */
export function applyStatus(world: World, u: SimUnit, type: StatusType, durationMs: number, opts: StatusOptions): void {
  if (u.dead) return;
  const now = world.timeMs;
  const enemy = opts.sourceTeam !== u.team;
  if (enemy && isUntargetable(u)) return;
  let dur = Math.max(0, durationMs);
  if (enemy && !opts.noReduction && CC_STATUSES.includes(type)) dur = ccDuration(dur, ccReductionOf(u));
  if (enemy && isHero(u) && CC_STATUSES.includes(type)) creditAssist(world, u, opts.sourceId);

  if (type === 'knockback' || type === 'pull') {
    const o = opts.origin ?? { x: u.x, y: u.y };
    let dx = u.x - o.x;
    let dy = u.y - o.y;
    let d = Math.hypot(dx, dy);
    if (d < 1e-6) {
      dx = opts.dir?.x ?? 1;
      dy = opts.dir?.y ?? 0;
      d = Math.hypot(dx, dy) || 1;
    }
    dx /= d;
    dy /= d;
    let travel: number;
    if (type === 'knockback') {
      travel = opts.distance ?? 0;
    } else {
      const source = world.getUnit(opts.sourceId);
      const stopAt = source && Math.hypot(source.x - o.x, source.y - o.y) < 1 ? source.radius + u.radius : u.radius;
      const full = Math.max(0, d - stopAt);
      travel = Math.min(opts.distance ?? full, full);
      dx = -dx;
      dy = -dy;
    }
    if (travel <= 0) return;
    const speed = dur > 0 ? Math.max(200, travel / (dur / 1000)) : type === 'knockback' ? KNOCKBACK_SPEED : PULL_SPEED;
    const travelMs = (travel / speed) * 1000;
    const motion: Motion = {
      kind: type,
      tx: u.x + dx * travel,
      ty: u.y + dy * travel,
      speed,
      untargetable: false,
      collide: true,
      hitRadius: u.radius,
      maxEndsAt: now + travelMs + 500,
      onDone: (_w, _arrived) => {
        u.statuses = u.statuses.filter((s) => s.type !== type);
      },
    };
    u.statuses = u.statuses.filter((s) => s.type !== type);
    u.statuses.push({ type, endsAt: now + travelMs + 100, sourceId: opts.sourceId, power: travel, key: '' });
    setMotion(world, u, motion);
    return;
  }

  if (dur <= 0) return;
  const endsAt = now + dur;
  const power = opts.power ?? 0;
  if (type === 'slow') {
    const key = opts.key || opts.sourceId;
    const s = u.statuses.find((x) => x.type === 'slow' && x.key === key);
    if (s) {
      s.endsAt = Math.max(s.endsAt, endsAt);
      s.power = power;
    } else u.statuses.push({ type, endsAt, sourceId: opts.sourceId, power, key });
    return;
  }
  const s = u.statuses.find((x) => x.type === type);
  if (s) {
    if (endsAt >= s.endsAt) {
      s.endsAt = endsAt;
      s.sourceId = opts.sourceId;
    }
    s.power = power;
  } else u.statuses.push({ type, endsAt, sourceId: opts.sourceId, power, key: opts.key ?? '' });
}

/** Crowd control by an enemy hero (summons credit their owner) counts toward assists (damage step records damage). */
function creditAssist(world: World, victim: SimHero, sourceId: string): void {
  let src = world.getUnit(sourceId);
  if (src && src.kind === 'summon') src = world.getUnit((src as SimSummon).ownerId);
  if (isHero(src) && src.team !== victim.team) victim.damagedBy.set(src.id, world.timeMs);
}

export function healUnit(world: World, u: SimUnit, amount: number): void {
  if (u.dead || amount <= 0) return;
  const before = u.hp;
  u.hp = Math.min(u.stats.maxHp, u.hp + amount);
  const healed = u.hp - before;
  if (healed >= 1) world.emit({ type: 'heal', data: { targetId: u.id, amount: healed, x: u.x, y: u.y } });
}

export interface DamageOptions {
  basic: boolean;
  kind: 'basic' | 'skill' | 'dot' | 'tower' | 'monster' | 'minion';
  ctx?: SkillCtx;
}

/**
 * Queues damage from `source` to `target` (applied in the damage step) and fires the attacker's
 * hooks: onBeforeDamage (multipliers), onBasicHit (basic), onSkillHit (skill effects of a cast).
 * Returns the estimated post-mitigation amount.
 */
export function dealDamage(world: World, source: SimUnit | undefined, target: SimUnit, raw: number, damageType: DamageType, opts: DamageOptions): number {
  if (target.dead || isUntargetable(target) || raw <= 0) return 0;
  let amount = raw;
  if (source && source.hooks.length > 0) {
    const src = opts.kind === 'basic' ? 'basic' : opts.kind === 'skill' ? 'skill' : 'dot';
    amount *= fireHooks(world, source, 'onBeforeDamage', target, { source: src }).damageMult;
  }
  world.queueDamage({
    sourceId: source?.id ?? opts.ctx?.casterId ?? '',
    targetId: target.id,
    amount,
    damageType,
    isBasicAttack: opts.basic,
    kind: opts.kind,
  });
  const now = world.timeMs;
  if (source && source !== target) {
    if (source.statuses.length) source.statuses = source.statuses.filter((s) => s.type !== 'stealth');
    if (isHero(source) || isHero(target)) {
      source.lastCombatAt = now;
      target.lastCombatAt = now;
    }
  }
  if (source && opts.basic) {
    // one shared key: several attackers refresh the same slow, it never adds up
    if (isHero(source) && isHero(target) && source.team !== target.team)
      applyStatus(world, target, 'slow', BASIC_HIT_SLOW_MS, { sourceId: source.id, sourceTeam: source.team, power: BASIC_HIT_SLOW, key: 'basicHit' });
    fireHooks(world, source, 'onBasicHit', target);
  }
  if (source && opts.kind === 'skill' && opts.ctx?.source === 'skill') fireSkillHit(world, source, target, opts.ctx);
  const resist = damageType === 'physical' ? target.stats.armor : damageType === 'magic' ? target.stats.mr : 0;
  return damageType === 'true' ? amount : mitigate(amount, resist);
}
