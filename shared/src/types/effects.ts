import type { DamageType, Scalar, SkillSlot, UnitKind } from './common';
import type { StatKey } from './stats';

/**
 * Crowd control and special states a unit can carry.
 * - stun: cannot move/attack/cast. airborne: same rules as stun, shown as a knock-up.
 * - root: cannot move, can attack/cast (except dash/blink actions).
 * - slow: `power` = fraction of move speed removed (0.3 = −30%). Multiple slows: strongest wins.
 * - silence: cannot cast skills.
 * - knockback / pull: forced movement (`distance` px) away from / toward the effect origin; counts as CC.
 * - taunt: forced to basic-attack the source unit.
 * - stealth: invisible to enemies (revealed when attacking/damaged? engine rule: attacking breaks stealth).
 * - undying: HP cannot drop below 1.
 * - untargetable: cannot be targeted or hit.
 * - nearsight: vision radius reduced to `power` px (Vesk ult).
 */
export type StatusType =
  | 'stun'
  | 'airborne'
  | 'root'
  | 'slow'
  | 'silence'
  | 'knockback'
  | 'pull'
  | 'taunt'
  | 'stealth'
  | 'undying'
  | 'untargetable'
  | 'nearsight';

/** Statuses that count as crowd control (reduced by tenacity, interrupt channels/recall). */
export const CC_STATUSES: readonly StatusType[] = [
  'stun',
  'airborne',
  'root',
  'slow',
  'silence',
  'knockback',
  'pull',
  'taunt',
] as const;

/**
 * A numeric amount (damage, heal, shield, dot tick). Every field is summed.
 * Fields ending with "Pct" are fractions (0.25 = 25%).
 * "caster*" = the unit that owns the skill/passive.
 * "target*" = the unit RECEIVING this effect (the recipient after `to` is resolved).
 * Each field is a {@link Scalar}, so it can vary by skill rank.
 */
export interface ValueDef {
  base?: Scalar;
  /** × caster total AD. */
  adRatio?: Scalar;
  /** × caster AP. */
  apRatio?: Scalar;
  casterMaxHpPct?: Scalar;
  casterMissingHpPct?: Scalar;
  targetMaxHpPct?: Scalar;
  targetMissingHpPct?: Scalar;
  targetCurrentHpPct?: Scalar;
  /** × post-mitigation damage dealt by the previous `damage` effect in the same effect list (lifesteal/drain). */
  lastDamagePct?: Scalar;
  /** × number of units hit by the enclosing shape. Only meaningful in a shape's `onCaster` list. */
  perHit?: Scalar;
  /** × damage recorded by a mark with `trackDamage` (only inside that mark's `onExpire`). */
  trackedDamagePct?: Scalar;
}

/**
 * Who receives an effect. Default `'target'` (the unit that was hit / the event's other unit).
 * `nearestAlly`: the caster's nearest allied hero within `radius` (Lumen passive).
 */
export type Recipient = 'target' | 'caster' | { nearestAlly: { radius: number; excludeSelf?: boolean } };

/** Condition checked when an effect/hook would apply. All set fields must be true (AND). */
export interface Condition {
  /** Recipient HP below this fraction of its max HP. */
  targetHpBelowPct?: number;
  casterHpBelowPct?: number;
  /** Caster is behind the recipient (outside the recipient's 180° facing half-plane). */
  fromBehind?: boolean;
  targetKinds?: readonly UnitKind[];
  targetHasMark?: string;
  targetHasStatus?: StatusType;
  casterInBush?: boolean;
  casterInJungle?: boolean;
  /** Caster has not moved for at least this many ms. */
  casterStationaryMs?: number;
  /** Caster has not dealt or taken hero damage for at least this many ms. */
  casterOutOfCombatMs?: number;
  /**
   * Caster has not taken damage from ANY source (heroes, minions, towers, monsters, dots) for at
   * least this many ms. Use it for "regen out of combat" items (casterOutOfCombatMs ignores minions/towers).
   */
  casterNotDamagedMs?: number;
  /**
   * OR group: at least one of these conditions must hold (each one is an AND of its own fields).
   * Combined with the other fields of this condition by AND.
   * Example (Gorrum passive): `{ anyOf: [{ targetKinds: ['hero'] }, { casterHpBelowPct: 0.4 }] }` on onDamaged.
   */
  anyOf?: readonly Condition[];
}

/**
 * Which units a shape/zone/hook affects.
 * Default `kinds` when omitted: every unit kind except 'tower' and 'nexus' (skills do not hit structures).
 */
export interface TargetFilter {
  /** 'self' = only the caster. */
  team: 'enemy' | 'ally' | 'any' | 'self';
  /** For team 'ally' / 'any': also include the caster. Default false. */
  includeSelf?: boolean;
  kinds?: readonly UnitKind[];
}

interface EffectBase {
  /** Recipient. Default 'target'. */
  to?: Recipient;
  /** Only applies if this holds. */
  condition?: Condition;
}

/** Deals damage. Mitigated by armor (physical) or mr (magic). */
export interface DamageEffect extends EffectBase {
  type: 'damage';
  damageType: DamageType;
  amount: ValueDef;
  /** Counts as a basic attack hit (triggers onBasicHit, lifesteal, fighter trait). Default false. */
  isBasicAttack?: boolean;
  /** Extra multipliers when a condition holds (Kage ult ×2 under 30% HP). */
  multiplierIf?: readonly { condition: Condition; multiplier: number }[];
}

/** Restores HP (never above max). */
export interface HealEffect extends EffectBase {
  type: 'heal';
  amount: ValueDef;
}

/** Temporary HP that absorbs damage first. Same `key` on the same unit replaces the old shield. */
export interface ShieldEffect extends EffectBase {
  type: 'shield';
  amount: ValueDef;
  durationMs: Scalar;
  key?: string;
}

/** Applies a status (CC or special state). */
export interface StatusEffect extends EffectBase {
  type: 'status';
  status: StatusType;
  durationMs: Scalar;
  /** slow: fraction removed; nearsight: vision radius px. */
  power?: Scalar;
  /** knockback/pull distance in px. For pull, omitted = pull all the way to the origin. */
  distance?: Scalar;
  /**
   * Origin for knockback/pull direction: the caster, the center of the shape that hit, or 'aim' =
   * along the skill direction (ctx.dir) whatever the relative position (dash push). Default 'caster'.
   */
  origin?: 'caster' | 'center' | 'aim';
  /** Visual hint for the client ('freeze', 'knockup'...). No gameplay meaning. */
  fx?: string;
}

/** Damage over time. Same `key` from the same caster refreshes instead of stacking. */
export interface DotEffect extends EffectBase {
  type: 'dot';
  damageType: DamageType;
  amountPerTick: ValueDef;
  tickMs: number;
  durationMs: Scalar;
  key: string;
}

/** One stat change inside a buff. `value` may vary by rank. */
export interface BuffMod {
  stat: StatKey;
  mode: 'flat' | 'pct';
  value: Scalar;
}

/** Temporary stat modifiers. Same `key` refreshes duration (and adds a stack up to `maxStacks`). */
export interface BuffEffect extends EffectBase {
  type: 'buff';
  mods: readonly BuffMod[];
  durationMs: Scalar;
  key?: string;
  maxStacks?: number;
}

/**
 * Invisible-to-gameplay counter on a unit, read by conditions/hooks.
 * Ragna passive (exclusive stacks), Ion passive (3 stacks pop), Ion ult (trackDamage + onExpire).
 */
export interface MarkEffect extends EffectBase {
  type: 'mark';
  markId: string;
  durationMs: Scalar;
  /** Default 1. Re-applying adds a stack (capped) and refreshes duration. */
  maxStacks?: number;
  /** The caster can have this mark on only one unit; marking a new unit clears the old one. */
  exclusive?: boolean;
  /** Record all damage the caster deals to the marked unit while marked (readable via trackedDamagePct). */
  trackDamage?: boolean;
  /** Fired the moment stacks reach maxStacks. Recipient = marked unit. */
  atMaxStacks?: { effects: readonly EffectDef[]; consume: boolean };
  /** Fired when the mark expires (not when consumed). Recipient = marked unit. */
  onExpire?: readonly EffectDef[];
}

/** Changes the caster's cooldowns. Always applies to the caster regardless of `to`. */
export interface CooldownEffect extends EffectBase {
  type: 'cooldown';
  /** 'others' = every slot except the skill that produced this effect. */
  slots: readonly SkillSlot[] | 'all' | 'others';
  reduceMs?: Scalar;
  /** Set remaining cooldown to 0. */
  reset?: boolean;
}

/** Spawns allied summons (SummonDef ids from the hero's `summons`). */
export interface SummonEffect extends EffectBase {
  type: 'summon';
  summonId: string;
  count: number;
  durationMs: Scalar;
  /** Spawn position: caster, the recipient's position ('target'), or the skill context point. */
  at: 'caster' | 'target' | 'point';
}

/** Escape hatch: engine implements `id` by hand. Use sparingly and list it in your report. */
export interface CustomEffect extends EffectBase {
  type: 'custom';
  id: string;
  params?: Record<string, number | string | boolean>;
}

/** Anything that happens to one unit. */
export type EffectDef =
  | DamageEffect
  | HealEffect
  | ShieldEffect
  | StatusEffect
  | DotEffect
  | BuffEffect
  | MarkEffect
  | CooldownEffect
  | SummonEffect
  | CustomEffect;
