import type { Scalar, SkillSlot } from './common';
import type { Condition, EffectDef, TargetFilter } from './effects';
import type { StatKey } from './stats';

/*
 * Skills are small scripts made of blocks (SkillAction). The engine runs `actions`
 * in order with a SkillContext:
 *   - origin : caster position (live)
 *   - dir    : unit vector caster → cursor, locked at cast time (channel with aim:'live' refreshes it)
 *   - point  : cursor point clamped to castRange; updated by projectile end, dash/blink arrival
 *   - target : selected unit for targeting 'unit' (or leap target)
 * See docs/ARCHITECTURE.md §6 for the full spec and worked examples.
 */

/** Where a shape is centered / starts. */
export type Anchor = 'caster' | 'point' | 'target';

/** Fields shared by every shape that hits units. */
interface HitShapeBase {
  filter: TargetFilter;
  /** Effects applied to every unit hit. */
  onHit: readonly EffectDef[];
  /** Effects applied once to the caster after hits resolve (ValueDef.perHit = number of units hit). */
  onCaster?: readonly EffectDef[];
  /** Max units hit (closest first). Default unlimited. */
  maxTargets?: number;
  /** Visual hint for the client. */
  fx?: string;
}

/** Moving circle. Stops on first hit unless `pierce`. */
export interface ProjectileAction extends HitShapeBase {
  kind: 'projectile';
  /** px/s. Skillshots should be ≥ PROJECTILE_MIN_SPEED (GAME_DESIGN §3). */
  speed: number;
  /** Max travel distance px. */
  range: number;
  /** Collision radius px. */
  radius: number;
  /** Start position. Default 'caster'. */
  from?: Anchor;
  /** true = passes through all units; number = passes through this many units. Default false. */
  pierce?: boolean | number;
  /** Default true. */
  stopAtWalls?: boolean;
  /** Area hit at the stop position (on hit or end of range). */
  explode?: { radius: number; filter: TargetFilter; onHit: readonly EffectDef[] };
  /** Actions run after the projectile stops; context `point` = stop position. */
  onEnd?: readonly SkillAction[];
}

/** Instant rectangle from the anchor along `dir`. */
export interface LineAction extends HitShapeBase {
  kind: 'line';
  length: number;
  width: number;
  /** Default 'caster'. */
  from?: Anchor;
  /** Default true: line is cut by walls. */
  stopAtWalls?: boolean;
}

/** Instant circle. */
export interface CircleAction extends HitShapeBase {
  kind: 'circle';
  radius: number;
  at: Anchor;
}

/** Instant cone from the caster facing `dir`. */
export interface ConeAction extends HitShapeBase {
  kind: 'cone';
  radius: number;
  /** Full opening angle in degrees. */
  angleDeg: number;
}

/** Effects on the caster only. */
export interface SelfAction {
  kind: 'self';
  effects: readonly EffectDef[];
}

/** Effects on the selected target unit (skill targeting 'unit'). */
export interface TargetAction {
  kind: 'target';
  filter: TargetFilter;
  effects: readonly EffectDef[];
  fx?: string;
}

/** Caster moves fast along a path. Stops at walls. Cannot be used while rooted. */
export interface DashAction {
  kind: 'dash';
  /**
   * 'aim'         : `distance` px along dir
   * 'awayFromAim' : `distance` px opposite to dir (Elara 2)
   * 'point'       : to context point (Ragna ult: where the spear landed)
   */
  to: 'aim' | 'awayFromAim' | 'point';
  distance?: number;
  /** px/s. */
  speed: number;
  /** Units touched along the path (each at most once). */
  filter?: TargetFilter;
  onHitAlongPath?: readonly EffectDef[];
  /** Stop at the first unit matching `filter`. Default false. */
  stopOnHit?: boolean;
  /** Collision radius used for path hits. Default = caster collision radius. */
  hitRadius?: number;
  /** Untargetable while dashing. Default false. */
  untargetable?: boolean;
  /** Run after arrival; context point = arrival position. */
  onArrive?: readonly SkillAction[];
}

/** Instant teleport. Cannot be used while rooted. */
export interface BlinkAction {
  kind: 'blink';
  /** 'aim': up to `distance` px toward the cursor (clamped out of walls). 'behindTarget': just behind context target. */
  to: 'aim' | 'behindTarget';
  distance: number;
  onArrive?: readonly SkillAction[];
}

/** Jump onto the context target and follow it if it moves (Aldric ult). */
export interface LeapToTargetAction {
  kind: 'leapToTarget';
  /** px/s. */
  speed: number;
  /** Default true. */
  untargetable?: boolean;
  /** Effects applied to the target on landing. */
  onLand: readonly EffectDef[];
  /** Optional area on landing (centered on caster). */
  landArea?: { radius: number; filter: TargetFilter; onHit: readonly EffectDef[] };
}

/** Wait before the next action. Caster is free to move unless a channel is active. */
export interface DelayAction {
  kind: 'delay';
  ms: number;
  /** Warning drawn on the ground during the delay (Pyra ult, Nguyệt Cơ 2). */
  telegraph?: { radius: number; at: Anchor };
}

/** Caster stays in place doing something over time. */
export interface ChannelAction {
  kind: 'channel';
  durationMs: number;
  /** Default true. */
  rootSelf?: boolean;
  /** What cancels the channel. Default ['cc']. Cancelling skips onComplete. */
  interruptedBy?: readonly ('cc' | 'move' | 'damage')[];
  /** 'live' = dir/point follow the cursor during the channel. Default 'locked'. */
  aim?: 'locked' | 'live';
  /** Fixed tick period. */
  tickMs?: number;
  /** Alternative tick period = 1000 / (caster attackSpeed × this). Rex ult = 4. */
  attackSpeedTicks?: number;
  onTick?: readonly SkillAction[];
  onComplete?: readonly SkillAction[];
}

/** Effects for one group of units inside a zone. */
export interface ZoneEffectGroup {
  filter: TargetFilter;
  /** Once per unit when it enters (or is inside at creation). */
  onEnter?: readonly EffectDef[];
  /** Every zone tick to every unit inside. */
  onTick?: readonly EffectDef[];
  /** Status/buff kept while inside; removed shortly (≤ 1 tick) after leaving. Durations here are ignored. */
  whileInside?: readonly EffectDef[];
}

/** Zone shape. rect is centered on the anchor; 'acrossAim' = long side perpendicular to dir (walls). */
export type ZoneShape =
  | { type: 'circle'; radius: number }
  | { type: 'rect'; length: number; width: number; orientation: 'alongAim' | 'acrossAim' };

/** Persistent area (wall, storm, trap, shield wall). */
export interface ZoneAction {
  kind: 'zone';
  shape: ZoneShape;
  at: Anchor;
  /** px moved along dir from the anchor (Atlas 2 shield in front of the caster). Default 0. */
  offset?: number;
  /** Zone moves with the caster. Default false. */
  followCaster?: boolean;
  durationMs: Scalar;
  /** Default 500. */
  tickMs?: number;
  groups: readonly ZoneEffectGroup[];
  /** Destroys projectiles of this side that touch the zone. */
  blocksProjectiles?: 'enemy' | 'all';
  /** Hidden from the enemy team (not sent to their clients). */
  hiddenFromEnemies?: boolean;
  /**
   * Trap mode: zone is inert until a unit matching `filter` enters; then `groups[].onEnter`
   * fire once and, if `consume`, the zone disappears. `armMs` = delay before it can trigger.
   */
  trigger?: { filter: TargetFilter; consume: boolean; armMs?: number };
  /** Max zones from this skill alive at once per caster; oldest removed. */
  maxActive?: number;
  /** When a unit matching `filter` dies inside: effects with recipient = dead unit (use summon at 'target'). */
  onUnitDeath?: { filter: TargetFilter; effects: readonly EffectDef[] };
  fx?: string;
}

/** Escape hatch: engine implements `id` by hand. Use sparingly. */
export interface CustomAction {
  kind: 'custom';
  id: string;
  params?: Record<string, number | string | boolean>;
}

/** One block of a skill script. */
export type SkillAction =
  | ProjectileAction
  | LineAction
  | CircleAction
  | ConeAction
  | SelfAction
  | TargetAction
  | DashAction
  | BlinkAction
  | LeapToTargetAction
  | DelayAction
  | ChannelAction
  | ZoneAction
  | CustomAction;

/** Events a passive (or skill-attached) hook can listen to. */
export type HookEvent =
  /** Before a basic attack fires. Supports damageMult and replaceAttack. */
  | 'onBasicAttack'
  /** A basic attack landed. Recipient 'target' = unit hit. */
  | 'onBasicHit'
  /** A skill effect damaged a unit. Recipient 'target' = unit hit. */
  | 'onSkillHit'
  /** Any outgoing damage is about to be applied. Supports damageMult and damagePerMarkStack. */
  | 'onBeforeDamage'
  /** Owner killed a unit (last hit). Recipient 'target' = victim. */
  | 'onKill'
  /**
   * Owner took damage. Recipient 'target' = attacker ('damaged by an enemy hero' = condition targetKinds ['hero']).
   * No attacker left (sourceless dot): target conditions fail and default-recipient effects are skipped; use to: 'caster'.
   */
  | 'onDamaged'
  /** Periodic; use intervalMs. */
  | 'onTick'
  /** Owner entered a bush. */
  | 'onEnterBush'
  /** A unit matching unitFilter died within `radius` of the owner. Recipient 'target' = dead unit. */
  | 'onUnitDeathNearby';

/** Reactive rule used by passives, class traits, items and skills (`SkillDef.hooks`). */
export interface PassiveHook {
  on: HookEvent;
  condition?: Condition;
  /** Fires on every Nth occurrence (per owner counter). Atlas 4th hit, Aldric 3rd hit, Rex 5th shot. */
  everyNth?: number;
  /** onTick period in ms. Default TICK_MS. */
  intervalMs?: number;
  /** Internal cooldown ms. */
  cooldownMs?: number;
  /**
   * Hooks of the same owner with the same group share one internal cooldown: when one fires,
   * every hook of the group waits its own `cooldownMs` (e.g. an onDamaged and an onTick trigger of one passive).
   */
  cooldownGroup?: string;
  /** onBeforeDamage: which damage counts. Default 'any'. */
  source?: 'basic' | 'skill' | 'any';
  /** onUnitDeathNearby. */
  radius?: number;
  unitFilter?: TargetFilter;
  /** onSkillHit: fire at most once per skill cast (mage trait). */
  oncePerCast?: boolean;
  /** Effects to apply (recipient default = event's 'target', see HookEvent). */
  effects?: readonly EffectDef[];
  /** onBasicAttack / onBeforeDamage: multiply the damage. */
  damageMult?: number;
  /** onBeforeDamage: +pct damage per stack of `markId` (placed by the owner) on the victim. */
  damagePerMarkStack?: { markId: string; pct: number };
  /** onBasicAttack: replace this attack with these actions (dir = toward attack target). */
  replaceAttack?: readonly SkillAction[];
}

/** Stat modifier that is always on while its condition holds (evaluated every tick). */
export interface ConditionalStatMod {
  stat: StatKey;
  mode: 'flat' | 'pct';
  value: number;
  condition?: Condition;
  /** Multiply value by owner's missing HP fraction (Kharzul: up to +60% AS at 0 HP). */
  scaleBy?: 'missingHpPct';
}

/** Stat aura given to units around the owner. */
export interface AuraDef {
  radius: number;
  filter: TargetFilter;
  mods: readonly { stat: StatKey; mode: 'flat' | 'pct'; value: number }[];
}

/** Hero passive (also used for items and jungle buffs). */
export interface PassiveDef {
  id: string;
  name: string;
  description: string;
  hooks?: readonly PassiveHook[];
  statMods?: readonly ConditionalStatMod[];
  auras?: readonly AuraDef[];
}

/** What the client draws while aiming. Purely visual. */
export type IndicatorDef =
  | { shape: 'line'; length: number; width: number }
  | { shape: 'circle'; radius: number; range: number }
  | { shape: 'cone'; radius: number; angleDeg: number }
  | { shape: 'unit'; range: number }
  | { shape: 'self'; radius?: number };

/** One of a hero's 3 skills. */
export interface SkillDef {
  id: string;
  slot: SkillSlot;
  name: string;
  description: string;
  /** 4 for slots 1/2, 2 for the ult (GAME_DESIGN §4). */
  maxRank: number;
  cooldownMs: Scalar;
  /**
   * direction: aim along cursor; point: ground target (clamped to castRange);
   * unit: needs a target (targetId or nearest valid unit to cursor within UNIT_TARGET_PICK_RADIUS);
   * self: no aim.
   */
  targeting: 'direction' | 'point' | 'unit' | 'self';
  /** Max cast distance for point/unit; for direction it is informative (indicator length). */
  castRange: number;
  /** Wind-up before actions start; caster cannot move. Default 0. */
  castTimeMs?: number;
  indicator: IndicatorDef;
  actions: readonly SkillAction[];
  /** Hooks active while the skill is learned (Vesk 2 reset on kill). */
  hooks?: readonly PassiveHook[];
}
