import type { AttackMsg, CastMsg, ServerEvents, SkillSlot, Team, Vec2, MapDef } from '@rift/shared';
import type { EntityView, GameNet, HeroView, Snapshot } from '../net';
import type { ProjectileLike } from '../render/frameState';

const SPEED = 330; // px/s
const ATTACK_RANGE = 140;
const ATTACK_EVERY_MS = 900;
const RESPAWN_MS = 6000;

type Listener = (e: never) => void;
type FakeHero = HeroView & { attackTargetId: string; attackingAt: number };
type FakeEntity = EntityView & { attackingAt?: number };

function blankHero(id: string, defId: string, name: string, team: Team, x: number, y: number, isLocal: boolean): FakeHero {
  return {
    id, kind: 'hero', defId, team, x, y, facing: 0, hp: 600, maxHp: 600, shield: 0, dead: false, statuses: [],
    sessionId: id, name, level: 1, xp: 0, gold: 500, skillPoints: 1,
    skillRanks: [0, 0, 0], cooldownEnds: [0, 0, 0], items: [], kills: 0, deaths: 0, assists: 0,
    respawnAt: 0, connected: true, isLocal, attackTargetId: '', attackingAt: -1e9,
  };
}

/**
 * Offline GameNet: local hero moves by input, a few fake heroes/minions walk circles.
 * Simulates the T2.1 combat fields (attackTargetId, attackingAt, projectiles) and damage/death events.
 * In the browser console: `__fakeNet.killLocal()` shows the death screen.
 */
export class FakeGameNet implements GameNet {
  readonly roomId = 'fake-room';
  readonly sessionId = 'me';
  readonly team: Team | null = 'blue';
  readonly pingMs = 42;

  private readonly me: FakeHero;
  private readonly bots: { h: FakeHero; cx: number; cy: number; r: number; w: number; phase: number }[] = [];
  private readonly minions: { e: FakeEntity; cx: number; cy: number; r: number; w: number }[] = [];
  private readonly respawnAt = new Map<string, number>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private move: Vec2 = { x: 0, y: 0 };
  private last = performance.now();
  private t0 = performance.now();
  private lockedId = '';
  private nextAttackAt = 0;
  private mid: Vec2;

  constructor(map: MapDef) {
    const spawn = map.bases.blue.heroSpawns[0] ?? { x: 300, y: 300 };
    this.me = blankHero('me', 'aldric', 'Player', 'blue', spawn.x, spawn.y, true);
    const mid = (this.mid = { x: (map.cols * map.tileSize) / 2, y: (map.rows * map.tileSize) / 2 });
    const defs: [string, string, Team][] = [
      ['pyra', 'Pyra', 'blue'], ['elara', 'Elara', 'blue'], ['kael', 'Kael', 'red'], ['nyx', 'Nyx', 'red'], ['grom', 'Grom', 'red'],
    ];
    defs.forEach(([defId, name, team], i) => {
      const h = blankHero(`bot${i}`, defId, name, team, mid.x, mid.y, false);
      h.hp = 200 + i * 90;
      this.bots.push({ h, cx: mid.x + (i - 2) * 120, cy: mid.y + (i % 2) * 150, r: 160 + i * 30, w: 0.5 + i * 0.1, phase: i });
    });
    // Enough minions to stress ~100 entities.
    for (let i = 0; i < 60; i++) {
      const team: Team = i % 2 ? 'red' : 'blue';
      const e: FakeEntity = {
        id: `m${i}`, kind: 'minion', defId: 'melee', team, x: 0, y: 0, facing: 0,
        hp: 300, maxHp: 400, shield: 0, dead: false, statuses: [],
      };
      this.minions.push({ e, cx: mid.x + ((i % 10) - 5) * 120, cy: mid.y + (Math.floor(i / 10) - 3) * 90, r: 40 + (i % 5) * 10, w: 0.6 + (i % 7) * 0.1 });
    }
    (globalThis as { __fakeNet?: unknown }).__fakeNet = this;
  }

  private emit<K extends keyof ServerEvents>(type: K, ev: ServerEvents[K]): void {
    for (const cb of this.listeners.get(type) ?? []) (cb as (e: ServerEvents[K]) => void)(ev);
  }

  private allTargets(): FakeEntity[] {
    return [...this.bots.map((b) => b.h as FakeEntity), ...this.minions.map((m) => m.e)];
  }

  /** Dev helper: kill the local hero to see the death screen and kill feed. */
  killLocal(): void {
    const now = performance.now() - this.t0;
    this.me.hp = 0;
    this.me.dead = true;
    this.me.respawnAt = now + RESPAWN_MS;
    this.emit('death', { unitId: 'me', unitKind: 'hero', killerId: 'bot2', assistIds: [], respawnAt: this.me.respawnAt });
  }

  private tickCombat(timeMs: number, dt: number): void {
    const me = this.me;
    if (me.dead && timeMs >= me.respawnAt) {
      me.dead = false;
      me.hp = me.maxHp;
    }
    for (const [id, at] of this.respawnAt) {
      if (timeMs >= at) {
        const t = this.allTargets().find((x) => x.id === id);
        if (t) { t.dead = false; t.hp = t.maxHp; }
        this.respawnAt.delete(id);
      }
    }
    const target = this.lockedId ? this.allTargets().find((x) => x.id === this.lockedId && !x.dead) : undefined;
    if (!target || me.dead) {
      this.lockedId = '';
      me.attackTargetId = '';
      return;
    }
    me.attackTargetId = target.id;
    const dx = target.x - me.x;
    const dy = target.y - me.y;
    const d = Math.hypot(dx, dy);
    me.facing = Math.atan2(dy, dx);
    if (d > ATTACK_RANGE) {
      me.x += (dx / d) * SPEED * dt;
      me.y += (dy / d) * SPEED * dt;
    } else if (timeMs >= this.nextAttackAt) {
      this.nextAttackAt = timeMs + ATTACK_EVERY_MS;
      me.attackingAt = timeMs;
      const crit = Math.random() < 0.2;
      const amount = Math.round((40 + Math.random() * 30) * (crit ? 1.8 : 1));
      const magic = Math.random() < 0.25;
      target.hp = Math.max(0, target.hp - amount);
      this.emit('damage', {
        sourceId: me.id, targetId: target.id, amount, absorbed: 0, damageType: magic ? 'magic' : 'physical',
        source: Math.random() < 0.3 ? 'skill' : 'basic', x: target.x, y: target.y,
        ...(crit ? { crit: true } : {}),
      } as ServerEvents['damage']);
      if (target.hp <= 0) {
        target.dead = true;
        const isHero = target.kind === 'hero';
        if (isHero) (target as FakeHero).respawnAt = timeMs + RESPAWN_MS;
        this.respawnAt.set(target.id, timeMs + RESPAWN_MS);
        this.emit('death', { unitId: target.id, unitKind: target.kind, killerId: me.id, assistIds: [], ...(isHero ? { respawnAt: timeMs + RESPAWN_MS } : {}) });
        this.lockedId = '';
      }
    }
  }

  snapshot(): Snapshot {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const timeMs = now - this.t0;
    const t = timeMs / 1000;
    if (!this.me.dead) {
      this.me.x += this.move.x * SPEED * dt;
      this.me.y += this.move.y * SPEED * dt;
    }
    for (const b of this.bots) {
      b.h.x = b.cx + Math.cos(t * b.w + b.phase) * b.r;
      b.h.y = b.cy + Math.sin(t * b.w + b.phase) * b.r;
      b.h.facing = t * b.w + b.phase + Math.PI / 2;
      if (Math.floor(t / 2 + b.phase) !== Math.floor((t - dt) / 2 + b.phase)) b.h.attackingAt = timeMs;
    }
    for (const m of this.minions) {
      m.e.x = m.cx + Math.cos(t * m.w) * m.r;
      m.e.y = m.cy + Math.sin(t * m.w) * m.r;
    }
    this.tickCombat(timeMs, dt);
    const projectiles: ProjectileLike[] = [0, 1, 2].map((i) => ({
      id: `p${i}`, ownerId: 'bot0', team: 'blue', x: this.mid.x + Math.cos(t * 1.5 + i * 2.1) * 220,
      y: this.mid.y + Math.sin(t * 1.5 + i * 2.1) * 130, angle: t * 1.5 + i * 2.1 + Math.PI / 2, radius: 7, fx: 'orb',
    }));
    return {
      timeMs,
      phase: 'playing',
      winner: '',
      local: this.me,
      heroes: [this.me, ...this.bots.map((b) => b.h)],
      units: this.minions.map((m) => m.e),
      zones: [],
      projectiles,
    } as Snapshot;
  }

  setInput(move: Vec2, aim: Vec2): void {
    this.move = move;
    if (this.lockedId === '' && !this.me.dead) this.me.facing = Math.atan2(aim.y - this.me.y, aim.x - this.me.x);
  }

  attack(msg: AttackMsg): void {
    if (msg.targetId) {
      this.lockedId = msg.targetId;
      return;
    }
    if (msg.point) {
      let best: FakeEntity | null = null;
      let bd = 120;
      for (const e of this.allTargets()) {
        if (e.team === this.me.team || e.dead) continue;
        const d = Math.hypot(e.x - msg.point.x, e.y - msg.point.y);
        if (d < bd) { bd = d; best = e; }
      }
      this.lockedId = best?.id ?? '';
    }
  }
  stopAttack(): void { this.lockedId = ''; }
  cast(_msg: CastMsg): void {}
  levelSkill(_slot: SkillSlot): void {}
  recall(): void {}
  buy(_itemId: string): void {}
  sell(_slot: number): void {}
  selectHero(_heroId: string): void {}

  on<K extends keyof ServerEvents>(type: K, cb: (event: ServerEvents[K]) => void): () => void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(cb as Listener);
    return () => { set.delete(cb as Listener); };
  }
  onConnectionChange(_cb: (state: 'connected' | 'reconnecting' | 'closed') => void): () => void {
    return () => {};
  }
  async leave(): Promise<void> {}
}
