import type { DamageType, HeroClass, ServerEvents, Stats, Team, Vec2 } from '@rift/shared';

/** Validated input waiting to be applied (one input = one INPUT_STEP_MS of movement). */
export interface QueuedInput {
  seq: number;
  move: Vec2;
  aim: Vec2;
}

/** Validated non-movement command (attack / stopAttack), applied at the start of the input system. */
export type QueuedCommand = { type: 'attack'; targetId?: string; point?: Vec2 } | { type: 'stopAttack' };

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

/** Server-side hero (plain data, no Colyseus). */
export interface SimHero {
  id: string;
  team: Team;
  /** HeroDef id, or `dev-<class>` when the hero has no HeroDef yet. */
  defId: string;
  heroClass: HeroClass;
  name: string;
  /** Index within the team, picks BaseDef.heroSpawns[spawnIndex]. */
  spawnIndex: number;
  x: number;
  y: number;
  /** Radians. */
  facing: number;
  radius: number;
  level: number;
  stats: Stats;
  hp: number;
  dead: boolean;
  /** Current WASD direction (unit or zero) from the last applied input. */
  move: Vec2;
  /** Cursor world position from the last applied input. */
  aim: Vec2;

  // ── input bookkeeping ──
  /** Highest seq accepted into the queue (older/duplicate seqs are dropped). */
  lastQueuedSeq: number;
  /** Highest seq applied by the sim (acked to the client as HeroState.lastInputSeq). */
  lastInputSeq: number;
  inputQueue: QueuedInput[];
  commandQueue: QueuedCommand[];
  /** Movement time (ms) the hero may still consume; refilled TICK_MS per tick, capped. */
  moveBudgetMs: number;
  /** Move directions to apply this tick, filled by the input system, consumed by movement. */
  pendingMoves: Vec2[];
  /** True when a non-zero WASD move was applied this tick (cancels windup / auto-approach). */
  movedByInput: boolean;

  // ── basic attack (T2.1) ──
  attack: AttackProfile;
  /** Locked basic-attack target id ('' = none). */
  attackTargetId: string;
  /** Auto-approach the locked target when out of range (cleared by WASD, set by attack msgs). */
  chasing: boolean;
  /** Match time (ms) when the next attack may start. */
  attackReadyAt: number;
  /** Match time when the current windup started (nominal, may be < tick time); -1 = no windup. */
  windupStart: number;
  /** Match time when the current windup fires; 0 = no windup. */
  windupEndsAt: number;
  /** Match time of the most recent windup start (for client animation); 0 = never. */
  attackingAt: number;

  // ── death / score ──
  /** Match time when the hero respawns (valid while dead). */
  respawnAt: number;
  kills: number;
  deaths: number;
  assists: number;
  /** Hero id → last match time it damaged this hero (assists). */
  damagedBy: Map<string, number>;
}

/** Homing basic-attack projectile. */
export interface SimProjectile {
  id: string;
  ownerId: string;
  team: Team;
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
  /** Hit (or fizzled) this tick: kept one more sync at the impact point, then removed. */
  done: boolean;
}

/** Damage waiting to be applied by the damage system (ARCHITECTURE §4 step 10). */
export interface PendingDamage {
  sourceId: string;
  targetId: string;
  /** Pre-mitigation amount. */
  amount: number;
  damageType: DamageType;
  isBasicAttack: boolean;
}

/** One-shot event for the room to broadcast (S2C). */
export type SimEvent = { [K in keyof ServerEvents]: { type: K; data: ServerEvents[K] } }[keyof ServerEvents];
