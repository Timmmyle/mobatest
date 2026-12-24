/*
 * GameNet implementation (T1.2): Colyseus room → render-ready Snapshot.
 *  - sends InputMsg at 20 Hz with an increasing seq (drift-free schedule)
 *  - predicts + reconciles the local hero (LocalPredictor, shared stepMove)
 *  - interpolates every other entity INTERPOLATION_DELAY_MS in the past
 *  - optional lag simulation (?lag=ms&jitter=ms) on both directions
 */
import { Client, type Room } from '@colyseus/sdk';
import {
  C2S,
  INPUT_STEP_MS,
  INTERPOLATION_DELAY_MS,
  RIFT_MAP,
  ROOM_MATCH,
  S2C,
  buildCollisionGrid,
  normalizeMove,
  type AttackMsg,
  type CastMsg,
  type CollisionGrid,
  type InputMsg,
  type JoinOptions,
  type MapDef,
  type PracticeMsg,
  type ServerEvents,
  type SkillSlot,
  type Team,
  type Vec2,
} from '@rift/shared';
import { serverUrl } from './connection';
import { extractFrame, type HeroFrame, type ServerFrame, type StateLike } from './frame';
import { InterpolationSet, ServerClock } from './interpolation';
import { DelayLine, lagFromQuery, type LagSettings } from './lag';
import { LocalPredictor } from './prediction';
import type { ConnState, DevCommands, EntityView, GameNet, HeroView, LobbyAction, ProjectileView, Snapshot } from './types';

export interface NetOptions {
  /** Override the server URL (default: serverUrl()). */
  serverUrl?: string;
  /** Simulated network conditions; default read from location.search (?lag=&jitter=). */
  lag?: LagSettings;
  /** Extra maps the client can resolve by id for prediction (RIFT_MAP is built in). */
  maps?: readonly MapDef[];
}

const EMPTY_SNAPSHOT: Snapshot = { timeMs: 0, phase: 'waiting', winner: '', local: null, heroes: [], units: [], zones: [], projectiles: [] };
/** If the send loop falls this many steps behind (background tab), skip instead of bursting. */
const MAX_CATCHUP_STEPS = 3;
const PING_INTERVAL_MS = 2000;
/**
 * While playing the server patches every tick: no state for this long means a dead / half-open
 * socket. net/ then drops the socket itself so the SDK reconnects (or reports 'closed').
 */
export const STALL_MS = 6000;
/**
 * SDK auto-reconnection, tuned to cover the server hold (RECONNECT_HOLD_MS = 60s): backoff
 * 2^n × 100ms capped at 3s → ~25 tries ≈ 65s. The server answers a token for a room that no longer
 * exists (server restarted) with FAILED_TO_RECONNECT → 'closed' right away.
 */
const RECONNECT = { maxRetries: 25, minDelay: 200, maxDelay: 3000, minUptime: 1000 } as const;

/** Pure-ish core, independent from Colyseus: fed frames and local time, produces snapshots. */
export class NetCore {
  readonly predictor = new LocalPredictor();
  readonly clock = new ServerClock();
  private interp = new InterpolationSet();
  /** Projectiles: own buffers, kept after removal until the render time reaches their last sample. */
  private projInterp = new InterpolationSet();
  private projSeen = new Map<string, { view: ProjectileView; firstT: number; lastT: number }>();
  private latest: ServerFrame | null = null;
  private mapId = '';
  private maps: Map<string, MapDef>;
  private grid: CollisionGrid | null = null;
  private seq = 0;
  private move: Vec2 = { x: 0, y: 0 };
  private aim: Vec2 = { x: 0, y: 0 };

  constructor(
    readonly sessionId: string,
    maps: readonly MapDef[] = [],
  ) {
    this.maps = new Map([RIFT_MAP, ...maps].map((m) => [m.id, m]));
  }

  get localHero(): HeroFrame | null {
    return this.latest?.heroes.find((h) => h.sessionId === this.sessionId) ?? null;
  }

  setInput(move: Vec2, aim: Vec2): void {
    this.move = normalizeMove(move);
    this.aim = Number.isFinite(aim?.x) && Number.isFinite(aim?.y) ? { x: aim.x, y: aim.y } : this.aim;
  }

  /** Builds the next InputMsg and predicts it locally. */
  nextInput(nowMs: number): InputMsg {
    const msg: InputMsg = { seq: ++this.seq, move: { ...this.move }, aim: { ...this.aim } };
    const me = this.localHero;
    if (me && !me.dead) this.predictor.applyInput(msg.seq, msg.move, moverOf(me), nowMs);
    return msg;
  }

  /** A server state frame arrived (after simulated lag). */
  onFrame(frame: ServerFrame, nowMs: number): void {
    this.latest = frame;
    this.clock.observe(frame.timeMs, nowMs);
    if (frame.mapId !== this.mapId) {
      this.mapId = frame.mapId;
      const map = this.maps.get(frame.mapId);
      this.grid = map ? buildCollisionGrid(map) : null;
      this.predictor.setGrid(this.grid);
    }
    // living towers / nexus block movement (prediction must match the server)
    const obstacles: { x: number; y: number; r: number }[] = [];
    for (const u of frame.units) {
      if ((u.kind === 'tower' || u.kind === 'nexus') && !u.dead) obstacles.push({ x: u.x, y: u.y, r: u.radius ?? 0 });
    }
    this.predictor.setObstacles(obstacles);
    const alive = new Set<string>();
    for (const h of frame.heroes) {
      if (h.sessionId === this.sessionId) {
        // The server acked a seq we never sent: a bot played our hero while we were disconnected.
        // Continue above it (lower seqs are refused as stale) and restart prediction.
        if (h.lastInputSeq > this.seq) {
          this.seq = h.lastInputSeq;
          this.predictor.reset();
        }
        this.predictor.reconcile({ x: h.x, y: h.y }, h.lastInputSeq, moverOf(h), h.dead);
        continue;
      }
      alive.add(h.id);
      this.interp.push(h.id, { t: frame.timeMs, x: h.x, y: h.y, facing: h.facing });
    }
    for (const u of frame.units) {
      alive.add(u.id);
      this.interp.push(u.id, { t: frame.timeMs, x: u.x, y: u.y, facing: u.facing });
    }
    this.interp.retain(alive);
    for (const p of frame.projectiles) {
      this.projInterp.push(p.id, { t: frame.timeMs, x: p.x, y: p.y, facing: p.angle });
      const seen = this.projSeen.get(p.id);
      if (seen) {
        seen.view = p;
        seen.lastT = frame.timeMs;
      } else this.projSeen.set(p.id, { view: p, firstT: frame.timeMs, lastT: frame.timeMs });
    }
    if (!this.localHero && this.predictor.isInitialized) this.predictor.reset();
  }

  snapshot(nowMs: number): Snapshot {
    const f = this.latest;
    if (!f) return EMPTY_SNAPSHOT;
    const serverNow = this.clock.now(nowMs);
    const renderT = serverNow - INTERPOLATION_DELAY_MS;
    let local: HeroView | null = null;
    const heroes: HeroView[] = [];
    for (const h of f.heroes) {
      const { lastInputSeq: _ack, ...view } = h;
      if (h.sessionId === this.sessionId) {
        const p = this.predictor.isInitialized && !h.dead ? this.predictor.render(nowMs) : { x: h.x, y: h.y };
        local = { ...view, x: p.x, y: p.y, facing: this.localFacing(h, p, f), isLocal: true };
        heroes.push(local);
      } else {
        heroes.push(this.place(view, renderT));
      }
    }
    const units = f.units.map((u) => this.place(u, renderT));
    const projectiles: ProjectileView[] = [];
    for (const [id, e] of this.projSeen) {
      if (renderT > e.lastT) {
        // flown past its last server sample (hit / fizzled / removed)
        this.projSeen.delete(id);
        this.projInterp.delete(id);
        continue;
      }
      if (renderT < e.firstT) continue; // not fired yet at render time
      const smp = this.projInterp.sample(id, renderT);
      projectiles.push(smp ? { ...e.view, x: smp.x, y: smp.y, angle: smp.facing } : { ...e.view });
    }
    return {
      timeMs: serverNow,
      phase: f.phase,
      winner: f.winner,
      local,
      heroes,
      units,
      zones: f.zones,
      mapId: f.mapId,
      hostId: f.hostId ?? '',
      ...(f.practice ? { practice: f.practice } : {}),
      projectiles,
      roster: f.roster ?? [],
    };
  }

  /**
   * Local hero facing: toward the locked target while standing still (attacking), otherwise the
   * predicted movement direction (server facing as fallback).
   */
  private localFacing(h: HeroFrame, pos: { x: number; y: number }, f: ServerFrame): number {
    const still = this.move.x === 0 && this.move.y === 0;
    if (still && h.attackTargetId) {
      const t = f.heroes.find((o) => o.id === h.attackTargetId) ?? f.units.find((o) => o.id === h.attackTargetId);
      if (t && !t.dead) return Math.atan2(t.y - pos.y, t.x - pos.x);
    }
    return this.predictor.facing ?? h.facing;
  }

  private place<T extends EntityView>(v: T, t: number): T {
    const s = this.interp.sample(v.id, t);
    return s ? { ...v, x: s.x, y: s.y, facing: s.facing } : { ...v };
  }
}

function moverOf(h: HeroFrame) {
  return { speed: h.moveSpeed ?? 0, radius: h.radius ?? 0 };
}

class ColyseusGameNet implements GameNet {
  readonly roomId: string;
  readonly sessionId: string;
  pingMs = 0;
  /** Dev commands (T3.1); the server ignores them in production. */
  readonly dev: DevCommands = {
    teleport: (x: number, y: number) => this.send(C2S.devTeleport, { x, y }),
    setLevel: (level: number) => this.send(C2S.devSetLevel, { level }),
    resetCooldowns: () => this.send(C2S.devResetCooldowns, {}),
  };
  private core: NetCore;
  private outgoing: DelayLine;
  private incoming: DelayLine;
  private listeners = new Map<string, Set<(e: never) => void>>();
  private connListeners = new Set<(s: ConnState) => void>();
  private sendTimer: ReturnType<typeof setInterval> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private nextSendAt = 0;
  private closed = false;
  private conn: ConnState = 'connected';
  /** performance.now() of the last state frame (stall watchdog). */
  private lastFrameAt = performance.now();
  private lastPhase = '';

  constructor(
    private room: Room,
    private lag: LagSettings,
    maps: readonly MapDef[],
  ) {
    this.roomId = room.roomId;
    this.sessionId = room.sessionId;
    this.core = new NetCore(room.sessionId, maps);
    this.outgoing = new DelayLine(lag);
    this.incoming = new DelayLine(lag);

    Object.assign(room.reconnection, RECONNECT);
    room.onStateChange((state) => {
      this.lastFrameAt = performance.now();
      this.lastPhase = (state as unknown as StateLike).phase;
      if (this.conn === 'reconnecting' && !room.reconnection.isReconnecting) this.setConn('connected');
      const frame = extractFrame(state as unknown as StateLike, this.sessionId);
      this.incoming.run(() => this.core.onFrame(frame, performance.now()));
    });
    for (const type of Object.values(S2C)) {
      room.onMessage(type, (payload: unknown) => {
        this.incoming.run(() => this.emit(type, payload));
      });
    }
    room.onDrop(() => this.setConn('reconnecting'));
    room.onReconnect(() => {
      this.lastFrameAt = performance.now();
      this.setConn('connected');
    });
    room.onLeave(() => {
      this.stopTimers();
      this.setConn('closed');
    });

    this.nextSendAt = performance.now();
    this.sendTimer = setInterval(() => this.pumpInputs(), INPUT_STEP_MS / 5);
    this.pingTimer = setInterval(() => this.measurePing(), PING_INTERVAL_MS);
    this.measurePing();
  }

  get team(): Team | null {
    const t = this.core.localHero?.team;
    return t === 'blue' || t === 'red' ? t : null;
  }

  snapshot(): Snapshot {
    return this.core.snapshot(performance.now());
  }

  setInput(move: Vec2, aim: Vec2): void {
    this.core.setInput(move, aim);
  }

  attack(msg: AttackMsg): void {
    this.send(C2S.attack, msg);
  }
  stopAttack(): void {
    this.send(C2S.stopAttack, {});
  }
  cast(msg: CastMsg): void {
    this.send(C2S.cast, msg);
  }
  levelSkill(slot: SkillSlot): void {
    this.send(C2S.levelSkill, { slot });
  }
  recall(): void {
    this.send(C2S.recall, {});
  }
  buy(itemId: string): void {
    this.send(C2S.buy, { itemId });
  }
  sell(slot: number): void {
    this.send(C2S.sell, { slot });
  }
  selectHero(heroId: string): void {
    this.send(C2S.selectHero, { heroId });
  }
  practice(msg: PracticeMsg): void {
    this.send(C2S.practice, msg);
  }
  lobby(action: LobbyAction): void {
    switch (action.type) {
      case 'addBot':
        this.send(C2S.lobbyAddBot, { team: action.team });
        break;
      case 'removeBot':
        this.send(C2S.lobbyRemoveBot, { team: action.team });
        break;
      case 'setTeam':
        this.send(C2S.lobbySetTeam, { team: action.team });
        break;
      case 'start':
        this.send(C2S.lobbyStart, { fillBots: action.fillBots });
        break;
    }
  }

  on<K extends keyof ServerEvents>(type: K, cb: (event: ServerEvents[K]) => void): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    const fn = cb as (e: never) => void;
    set.add(fn);
    return () => set.delete(fn);
  }

  onConnectionChange(cb: (state: ConnState) => void): () => void {
    this.connListeners.add(cb);
    return () => this.connListeners.delete(cb);
  }

  async leave(): Promise<void> {
    this.stopTimers();
    if (this.closed) return;
    this.closed = true;
    await this.room.leave();
  }

  /** Drift-free 20 Hz: sends one input per elapsed INPUT_STEP_MS, never bursts after a stall. */
  private pumpInputs(): void {
    const now = performance.now();
    if (now - this.nextSendAt > MAX_CATCHUP_STEPS * INPUT_STEP_MS) this.nextSendAt = now;
    while (now >= this.nextSendAt) {
      const msg = this.core.nextInput(now);
      this.send(C2S.input, msg);
      this.nextSendAt += INPUT_STEP_MS;
    }
  }

  get connection(): ConnState {
    return this.conn;
  }

  /** Stall watchdog (runs with the ping timer). */
  private checkStall(): void {
    if (this.closed || this.conn !== 'connected' || this.lastPhase !== 'playing') return;
    if (performance.now() - this.lastFrameAt < STALL_MS + this.lag.lagMs + this.lag.jitterMs) return;
    this.setConn('reconnecting');
    // close without consent: the SDK treats it as a drop and retries with the reconnection token
    this.room.leave(false).catch(() => {});
  }

  private measurePing(): void {
    if (this.closed) return;
    this.checkStall();
    try {
      this.room.ping((ms) => {
        const rtt = ms + 2 * this.lag.lagMs + this.lag.jitterMs;
        this.pingMs = this.pingMs === 0 ? rtt : this.pingMs * 0.7 + rtt * 0.3;
      });
    } catch {
      // connection not open
    }
  }

  private send(type: string, payload: unknown): void {
    this.outgoing.run(() => {
      if (!this.closed) this.room.send(type, payload);
    });
  }

  private emit(type: string, payload: unknown): void {
    this.listeners.get(type)?.forEach((cb) => (cb as (e: unknown) => void)(payload));
  }

  private setConn(s: ConnState): void {
    if (s === 'closed') this.closed = true;
    if (this.conn === s) return;
    if (this.conn === 'closed') return; // final
    this.conn = s;
    this.connListeners.forEach((cb) => cb(s));
  }

  private stopTimers(): void {
    if (this.sendTimer) clearInterval(this.sendTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.sendTimer = this.pingTimer = null;
  }
}

/**
 * Joins (or creates) a match and returns the GameNet scenes use.
 * Lag simulation: open the page with ?lag=100 (one-way ms, both directions) and optionally &jitter=30.
 */
export async function joinMatch(options: JoinOptions & NetOptions & { roomCode?: string } = {}): Promise<GameNet> {
  const { serverUrl: url, lag, maps, ...join } = options;
  const client = new Client(url ?? serverUrl());
  // Bot matches and custom rooms are private and always fresh; a room code joins that room;
  // online play shares the public room.
  const { roomCode, ...opts } = join;
  const room = roomCode
    ? await client.joinById(roomCode, opts)
    : opts.fillBots || opts.lobby
      ? await client.create(ROOM_MATCH, opts)
      : await client.joinOrCreate(ROOM_MATCH, opts);
  const settings = lag ?? lagFromQuery(typeof location !== 'undefined' ? location.search : '');
  return new ColyseusGameNet(room, settings, maps ?? []);
}
