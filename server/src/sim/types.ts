import type {
  DamageType,
  EffectDef,
  HeroClass,
  HeroDef,
  PassiveHook,
  ServerEvents,
  SkillAction,
  SkillDef,
  SkillSlot,
  Stats,
  StatKey,
  StatusType,
  SummonDef,
  JungleCampDef,
  PassiveDef,
  Team,
  TargetFilter,
  UnitKind,
  Vec2,
  ZoneAction,
} from '@rift/shared';

/** Validated input waiting to be applied (one input = one INPUT_STEP_MS of movement). */
export interface QueuedInput {
  seq: number;
  move: Vec2;
  aim: Vec2;
}

/** Validated non-movement command, applied at the start of the input system (attack) or by the skills system (cast). */
export type QueuedCommand =
  | { type: 'attack'; targetId?: string; point?: Vec2 }
  | { type: 'stopAttack' }
  | { type: 'levelSkill'; slot: SkillSlot }
  | { type: 'recall' }
  | { type: 'buy'; itemId: string }
  | { type: 'sell'; slot: number };

/** Validated cast request, processed by the skills system (ARCHITECTURE §4 step 5). */
export interface QueuedCast {
  slot: SkillSlot;
  point: Vec2;
  targetId?: string;
}

/** How a unit delivers its basic attack (resolved once from HeroDef / class). */
export interface AttackProfile {
  ranged: boolean;
  /** Homing projectile speed px/s (ranged only). */
  projectileSpeed: number;
  /** Fixed windup from HeroDef (ms); undefined → WINDUP_FRACTION of the attack period. */
  windupMs?: number;
  /** Visual hint for the projectile / swing (ProjectileView.fx). */
  fx: string;
}

// ── statuses, buffs, shields... (T3.1) ──────────────────────────────────────

/** One active status. Slows are kept per source key (strongest wins); other types keep one entry. */
export interface SimStatus {
  type: StatusType;
  /** Match time ms when it ends. */
  endsAt: number;
  sourceId: string;
  /** slow: fraction removed; nearsight: vision radius. */
  power: number;
  /** Separates slow instances ('' for other statuses). */
  key: string;
}

export interface SimShield {
  key: string;
  amount: number;
  endsAt: number;
  sourceId: string;
}

export interface SimBuff {
  key: string;
  sourceId: string;
  mods: { stat: StatKey; mode: 'flat' | 'pct'; value: number }[];
  stacks: number;
  maxStacks: number;
  endsAt: number;
}

export interface SimDot {
  key: string;
  sourceId: string;
  damageType: DamageType;
  /** Effect list (single damage-like effect) re-evaluated every tick against the recipient. */
  effect: Extract<EffectDef, { type: 'dot' }>;
  ctx: SkillCtx;
  nextAt: number;
  endsAt: number;
}

export interface SimMark {
  markId: string;
  sourceId: string;
  stacks: number;
  maxStacks: number;
  endsAt: number;
  trackDamage: boolean;
  tracked: number;
  def: Extract<EffectDef, { type: 'mark' }>;
  ctx: SkillCtx;
}

/** Forced / scripted movement (dash, leap, knockback, pull). Processed by the movement system. */
export interface Motion {
  kind: 'dash' | 'leap' | 'knockback' | 'pull';
  tx: number;
  ty: number;
  /** Leap: follows this unit. */
  followId?: string;
  speed: number;
  /** Untargetable while moving. */
  untargetable: boolean;
  /** Walls stop the motion (false for leaps). */
  collide: boolean;
  /** Path hits (dash). */
  filter?: TargetFilter;
  onHitAlongPath?: readonly EffectDef[];
  stopOnHit?: boolean;
  hitRadius: number;
  hitIds?: Set<string>;
  ctx?: SkillCtx;
  /** Hard time limit (match ms). */
  maxEndsAt: number;
  /** Called once when the motion ends. arrived=false when replaced/cancelled. */
  onDone?: (world: import('./World').World, arrived: boolean) => void;
}

/** Execution context of a skill script (ARCHITECTURE §6.2). Copied when a script branches. */
export interface SkillCtx {
  casterId: string;
  team: UnitTeam;
  /** SkillDef id / passive id / '' for plain basic attacks. */
  skillId: string;
  slot: SkillSlot | 0;
  rank: number;
  dir: Vec2;
  point: Vec2;
  targetId: string;
  /** Unique per cast (oncePerCast hooks, mage trait). */
  castId: number;
  /** Where this effect chain comes from: only 'skill' fires onSkillHit. */
  source: 'skill' | 'basic' | 'passive';
}

/** A running skill script (sequence of actions). */
export interface SimScript {
  id: number;
  ctx: SkillCtx;
  actions: readonly SkillAction[];
  index: number;
  /** Paused until this match time (delay). */
  waitUntil: number;
  /** Paused until a motion / channel finishes (resumed by callback). */
  blocked: boolean;
  done: boolean;
  /** Called when the script finishes or aborts. */
  onFinish?: (world: import('./World').World, completed: boolean) => void;
}

export interface SimChannel {
  script: SimScript;
  action: Extract<SkillAction, { kind: 'channel' }>;
  ctx: SkillCtx;
  startedAt: number;
  endsAt: number;
  nextTickAt: number;
}

export interface SimCasting {
  skill: SkillDef;
  slot: SkillSlot;
  ctx: SkillCtx;
  endsAt: number;
}

/** One hook owned by a unit (passive, learned skill or item). */
export interface HookEntry {
  hook: PassiveHook;
  /** Skill slot for SkillDef.hooks (active only while learned; rank read live). 0 = passive. */
  slot: SkillSlot | 0;
  sourceId: string;
  count: number;
  readyAt: number;
  nextTickAt: number;
  lastCastId: number;
}

/** Team of any unit: jungle monsters are 'neutral' (enemy of both teams). */
export type UnitTeam = Team | 'neutral';

/** Fields shared by every simulated unit (heroes, summons, structures, monsters). */
export interface SimUnit {
  id: string;
  kind: UnitKind;
  team: UnitTeam;
  defId: string;
  x: number;
  y: number;
  /** Radians. */
  facing: number;
  radius: number;
  level: number;
  /** Current stats (recomputed every tick by the stats system from baseStats + modifiers). */
  stats: Stats;
  /** Stats before modifiers. Assigning a new object to `stats` (tests/dev) replaces this. */
  baseStats: Stats;
  /** Object last written by the stats system (detects external `stats =` assignments). */
  computedStats: Stats | null;
  hp: number;
  dead: boolean;

  statuses: SimStatus[];
  shields: SimShield[];
  buffs: SimBuff[];
  dots: SimDot[];
  marks: SimMark[];
  motion: Motion | null;
  /** Last match time the unit moved (casterStationaryMs). */
  lastMovedAt: number;
  /** Last match time it dealt or took damage involving a hero (casterOutOfCombatMs, assassin trait). */
  lastCombatAt: number;
  /** Last match time it took damage (channel interruptedBy 'damage'). */
  lastDamagedAt: number;
  /** Aura mods received this tick (filled by the stats system). */
  auraMods: { stat: StatKey; mode: 'flat' | 'pct'; value: number }[];
  hooks: HookEntry[];
  inBush: boolean;
  inJungle: boolean;
  /** Takes no damage (structure protection order, monster walking home) (M4). */
  invulnerable: boolean;
  /** Temporary passives (jungle buffs); their hooks live in `hooks` with sourceId = passive id (M4). */
  timedPassives: SimTimedPassive[];
  /** Vision (M5): seen inside its bush until this match time (it dealt damage). Undefined = never. */
  revealedUntil?: number;
}

/** A PassiveDef granted for a limited time (red / blue buff). */
export interface SimTimedPassive {
  /** Buff id shown to clients ('red' | 'blue'). */
  buffId: string;
  passive: PassiveDef;
  endsAt: number;
}

/** Server-side hero (plain data, no Colyseus). */
export interface SimHero extends SimUnit {
  kind: 'hero';
  team: Team;
  /** HeroDef id, or `dev-<class>` when the hero has no HeroDef yet. */
  def: HeroDef | null;
  heroClass: HeroClass;
  name: string;
  /** Index within the team, picks BaseDef.heroSpawns[spawnIndex]. */
  spawnIndex: number;
  /** Current WASD direction (unit or zero) from the last applied input. */
  move: Vec2;
  /** Cursor world position from the last applied input. */
  aim: Vec2;

  // ── input bookkeeping ──
  lastQueuedSeq: number;
  lastInputSeq: number;
  inputQueue: QueuedInput[];
  commandQueue: QueuedCommand[];
  castQueue: QueuedCast[];
  moveBudgetMs: number;
  pendingMoves: Vec2[];
  /** True when WASD actually moved the hero this tick (cancels windup / auto-approach). */
  movedByInput: boolean;
  /** True when a non-zero WASD input was applied this tick, even if the hero could not move (channel interrupt). */
  pressedMove: boolean;

  // ── basic attack (T2.1) ──
  attack: AttackProfile;
  attackTargetId: string;
  chasing: boolean;
  /** Match ms of the last accepted attack command (held left mouse resends every ~200ms). */
  lastAttackCmdAt: number;
  attackReadyAt: number;
  windupStart: number;
  windupEndsAt: number;
  attackingAt: number;

  // ── skills (T3.1) ──
  /** Ranks of slots 1..3 (index 0 = slot 1). */
  skillRanks: [number, number, number];
  skillPoints: number;
  /** Match time when slot i+1 is ready. */
  cooldownEnds: [number, number, number];
  casting: SimCasting | null;
  channel: SimChannel | null;
  /** castId that last triggered the mage trait (once per cast). */
  mageTraitCastId: number;

  // ── progression (M4) ──
  /** Total XP (level from XP_TABLE). */
  xp: number;
  /** Current gold (integer). */
  gold: number;

  // ── death / score ──
  respawnAt: number;
  kills: number;
  /** Kills in the running multi kill and the time of the last one. */
  multiKills: number;
  lastKillAt: number;
  deaths: number;
  assists: number;
  /** Enemy heroes (summons credit their owner) that damaged or crowd-controlled this hero → last time (assists). */
  damagedBy: Map<string, number>;
  /** Creep score: lane minions + jungle monsters last-hit (M5). */
  cs: number;

  // ── shop / recall (M5) ──
  /** Item id per inventory slot ('' = empty), length ITEM_SLOTS. */
  items: string[];
  /** Recall channel (B) in progress, or null. */
  recall: { startedAt: number; endsAt: number } | null;
}

/** Allied unit created by a summon effect. */
export interface SimSummon extends SimUnit {
  kind: 'summon';
  team: Team;
  ownerId: string;
  def: SummonDef;
  attack: AttackProfile;
  expiresAt: number;
  targetId: string;
  attackReadyAt: number;
  windupEndsAt: number;
  attackingAt: number;
}

/** Tower / nexus data (M4). */
export interface StructureInfo {
  /** TowerPlacement tier, or 'core' for the nexus building itself. */
  tier: 'outer' | 'inner' | 'nexus' | 'core';
  /** TowerPlacement lane ('top' | 'bot' | 'base'). */
  lane: string;
  /** Raw damage per shot (0 = does not shoot). */
  damage: number;
  range: number;
  /** Hero hit by the previous consecutive shots (ramp) and how many shots in a row. */
  rampTargetId: string;
  rampHits: number;
  /** Enemy hero that damaged an allied hero within range (switch target); set by the damage system. */
  aggroHeroId: string;
}

/** Jungle monster data (M4). */
export interface MonsterInfo {
  campId: string;
  /** Spawn spot (walks back here on leash reset). */
  homeX: number;
  homeY: number;
  homeFacing: number;
  xp: number;
  gold: number;
  /** Walking home after a leash reset: invulnerable, ignores everyone. */
  returning: boolean;
  /** Progress sample while walking (chase or way home): position and time of the last real progress. */
  progressAt: number;
  progressX: number;
  progressY: number;
}

/** Lane minion data (M5). */
export interface MinionInfo {
  type: 'melee' | 'ranged';
  /** LaneDef id. */
  lane: string;
  /** Own team's waypoints of the lane (spawn → enemy nexus). */
  path: readonly Vec2[];
  /** Index of the waypoint walked to (path.length = end reached). */
  wp: number;
  xp: number;
  gold: number;
  /** Stuck detection: position sampled at `stuckCheckAt`. */
  stuckCheckAt: number;
  stuckX: number;
  stuckY: number;
  /** Side-step around a blocker until this time (sign = side). */
  sidestepUntil: number;
  sidestepSign: number;
  /** Fighting a hero for calling for help until this time. */
  helpUntil: number;
}

/** Engine-driven non-hero unit: towers, nexus, monsters, minions (later herald). */
export interface SimNpc extends SimUnit {
  /** null = never attacks. */
  attack: AttackProfile | null;
  targetId: string;
  attackReadyAt: number;
  windupEndsAt: number;
  attackingAt: number;
  structure?: StructureInfo;
  monster?: MonsterInfo;
  /** Lane walker data: minions and the Rift Herald (kind 'herald', which also has `herald`). */
  minion?: MinionInfo;
  /** Rift Herald (boss reward, M5): despawns at expiresAt. */
  herald?: { expiresAt: number };
}

/** Runtime state of a jungle camp (M4). */
export interface SimCamp {
  id: string;
  def: JungleCampDef;
  x: number;
  y: number;
  /** Spawn spot per monster. */
  spawns: readonly Vec2[];
  /** Ids of living monsters. */
  alive: string[];
  /** Match time of the next spawn (Infinity while monsters are up). */
  spawnAt: number;
  /** Units that hit a monster of this camp → last hit time (the whole camp fights back). */
  aggro: Map<string, number>;
}

/** Homing basic-attack projectile. */
export interface SimProjectile {
  id: string;
  ownerId: string;
  team: UnitTeam;
  targetId: string;
  x: number;
  y: number;
  angle: number;
  radius: number;
  speed: number;
  /** Raw (pre-mitigation) damage, fixed when the projectile is fired. */
  damage: number;
  damageType: DamageType;
  fx: string;
  done: boolean;
  /** Damage event label for towers / monsters (undefined = hero/summon basic attack, fires onBasicHit). */
  kind?: 'tower' | 'monster' | 'minion';
}

/** Skill projectile (SkillAction 'projectile'): flies straight, hits units on its path. */
export interface SimSkillShot {
  id: string;
  ownerId: string;
  team: UnitTeam;
  action: Extract<SkillAction, { kind: 'projectile' }>;
  ctx: SkillCtx;
  x: number;
  y: number;
  dx: number;
  dy: number;
  travelled: number;
  hitIds: Set<string>;
  hits: number;
  fx: string;
  skillId: string;
  done: boolean;
}

/** Persistent zone (SkillAction 'zone'). */
export interface SimZone {
  id: string;
  ownerId: string;
  team: UnitTeam;
  skillId: string;
  action: ZoneAction;
  ctx: SkillCtx;
  x: number;
  y: number;
  /** Angle of the rect "length" axis. */
  angle: number;
  createdAt: number;
  endsAt: number;
  nextTickAt: number;
  /** groupIndex:unitId pairs that already got onEnter. */
  entered: Set<string>;
  /** Trap mode: still waiting for its trigger. */
  armed: boolean;
}

/** Damage waiting to be applied by the damage system (ARCHITECTURE §4 step 10). */
export interface PendingDamage {
  sourceId: string;
  targetId: string;
  /** Pre-mitigation amount (after onBeforeDamage multipliers). */
  amount: number;
  damageType: DamageType;
  isBasicAttack: boolean;
  /** Event source label. Default: basic → 'basic', else 'skill'. */
  kind?: 'basic' | 'skill' | 'dot' | 'tower' | 'monster' | 'minion';
}

/** One-shot event for the room to broadcast (S2C). `onlyTo` = hero id of the only recipient. */
export type SimEvent = { [K in keyof ServerEvents]: { type: K; data: ServerEvents[K]; onlyTo?: string } }[keyof ServerEvents];
