/*
 * Client-side prediction + reconciliation for the local hero.
 *
 * Every sent input = one INPUT_STEP_MS movement step (same rule as the server's input system).
 * predicted = server position (at ack) + replay of every input the server has not acked yet,
 * using the shared stepMove(), so with equal speed/map the prediction is exact.
 *
 * Rendering: the predicted position only changes when an input is sent (20 Hz), so the view
 * lerps from the previous to the current predicted position over one step, and any
 * reconciliation correction is added as an offset that decays quickly (no visible snap).
 */
import { INPUT_STEP_MS, stepMove, type CollisionGrid, type Vec2 } from '@rift/shared';
import { pushOutOfObstacles, type CircleObstacle } from './obstacles';

export interface PendingInput {
  seq: number;
  move: Vec2;
}

export interface MoverParams {
  speed: number;
  radius: number;
}

/** Corrections larger than this snap instantly (respawn, teleport, blink). */
export const SNAP_DISTANCE = 200;
/** Time constant (ms) of the correction-offset decay. */
export const CORRECTION_TAU_MS = 80;
/** Safety cap on unacked inputs kept for replay (~3 s). */
export const MAX_PENDING = 60;

export class LocalPredictor {
  private pending: PendingInput[] = [];
  private pred: Vec2 = { x: 0, y: 0 };
  private prev: Vec2 = { x: 0, y: 0 };
  private error: Vec2 = { x: 0, y: 0 };
  private lastInputAt = 0;
  private lastRenderAt = 0;
  private initialized = false;
  lastAck = 0;
  /** Latest facing from predicted movement (radians), null until the hero moves. */
  facing: number | null = null;

  constructor(private grid: CollisionGrid | null = null) {}

  setGrid(grid: CollisionGrid | null): void {
    this.grid = grid;
  }

  private obstacles: readonly CircleObstacle[] = [];

  /** Living towers / nexus (M4): blocking circles, same rule as the server movement system. */
  setObstacles(obstacles: readonly CircleObstacle[]): void {
    this.obstacles = obstacles;
  }

  get isInitialized(): boolean {
    return this.initialized;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  /** Current predicted (logical) position, without render smoothing. */
  get position(): Vec2 {
    return { x: this.pred.x, y: this.pred.y };
  }

  /** Records a just-sent input and advances the prediction by one step. */
  applyInput(seq: number, move: Vec2, p: MoverParams, nowMs: number): void {
    if (!this.initialized) return;
    this.pending.push({ seq, move });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
    // fold the not-yet-rendered part of the previous step into the start point
    this.prev = this.lerpedBase(nowMs);
    this.pred = this.step(this.pred, move, p);
    this.lastInputAt = nowMs;
    if (move.x !== 0 || move.y !== 0) this.facing = Math.atan2(move.y, move.x);
  }

  /**
   * Authoritative state arrived: server position after applying inputs up to `ackSeq`.
   * Drops acked inputs, replays the rest, turns the jump into a decaying offset.
   */
  reconcile(server: Vec2, ackSeq: number, p: MoverParams, frozen = false): void {
    if (!this.initialized) {
      this.initialized = true;
      this.pred = { x: server.x, y: server.y };
      this.prev = { ...this.pred };
      this.lastAck = ackSeq;
      this.pending = this.pending.filter((i) => i.seq > ackSeq);
      return;
    }
    if (ackSeq >= this.lastAck) this.lastAck = ackSeq;
    this.pending = this.pending.filter((i) => i.seq > this.lastAck);
    let next = { x: server.x, y: server.y };
    if (!frozen) for (const input of this.pending) next = this.step(next, input.move, p);
    const dx = this.pred.x - next.x;
    const dy = this.pred.y - next.y;
    if (dx === 0 && dy === 0) return;
    if (Math.hypot(dx, dy) > SNAP_DISTANCE) {
      this.error = { x: 0, y: 0 };
      this.prev = { ...next };
    } else {
      // shift the render base into the new frame and keep the view continuous via the offset
      this.prev = { x: this.prev.x - dx, y: this.prev.y - dy };
      this.error = { x: this.error.x + dx, y: this.error.y + dy };
    }
    this.pred = next;
  }

  /** Hard reset (e.g. local hero removed). */
  reset(): void {
    this.initialized = false;
    this.pending = [];
    this.error = { x: 0, y: 0 };
    this.facing = null;
  }

  /** Smoothed position to draw at `nowMs`. Call once per frame. */
  render(nowMs: number): Vec2 {
    const dt = this.lastRenderAt === 0 ? 0 : Math.max(0, nowMs - this.lastRenderAt);
    this.lastRenderAt = nowMs;
    const k = Math.exp(-dt / CORRECTION_TAU_MS);
    this.error = { x: this.error.x * k, y: this.error.y * k };
    if (Math.abs(this.error.x) < 0.01) this.error.x = 0;
    if (Math.abs(this.error.y) < 0.01) this.error.y = 0;
    const base = this.lerpedBase(nowMs);
    return { x: base.x + this.error.x, y: base.y + this.error.y };
  }

  private lerpedBase(nowMs: number): Vec2 {
    const t = Math.min(1, Math.max(0, (nowMs - this.lastInputAt) / INPUT_STEP_MS));
    return { x: this.prev.x + (this.pred.x - this.prev.x) * t, y: this.prev.y + (this.pred.y - this.prev.y) * t };
  }

  private step(pos: Vec2, move: Vec2, p: MoverParams): Vec2 {
    if (this.grid) {
      const q = stepMove(this.grid, pos, move, p.speed, INPUT_STEP_MS, p.radius);
      return this.obstacles.length ? pushOutOfObstacles(this.grid, q.x, q.y, p.radius, this.obstacles) : q;
    }
    const d = (p.speed * INPUT_STEP_MS) / 1000;
    return { x: pos.x + move.x * d, y: pos.y + move.y * d };
  }
}
