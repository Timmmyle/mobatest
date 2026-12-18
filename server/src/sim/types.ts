import type { HeroClass, Stats, Team, Vec2 } from '@rift/shared';

/** Validated input waiting to be applied (one input = one INPUT_STEP_MS of movement). */
export interface QueuedInput {
  seq: number;
  move: Vec2;
  aim: Vec2;
}

/** Server-side hero (plain data, no Colyseus). */
export interface SimHero {
  id: string;
  team: Team;
  /** HeroDef id ('' or unknown id → default stats). */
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
  /** Movement time (ms) the hero may still consume; refilled TICK_MS per tick, capped. */
  moveBudgetMs: number;
  /** Move directions to apply this tick, filled by the input system, consumed by movement. */
  pendingMoves: Vec2[];
}
