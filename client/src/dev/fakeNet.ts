import { buildCollisionGrid, moveCircle, resolveCircle, getHero, getItem, ITEM_SLOTS, RECALL_MS, SELL_REFUND_RATIO, SKILL_MAX_RANK, type AttackMsg, type CastMsg, type ServerEvents, type SkillAction, type SkillSlot, type Team, type Vec2, type MapDef, type CollisionGrid, type SkillDef, type EffectDef } from '@rift/shared';
import type { ConnState, EntityView, GameNet, HeroView, RosterEntry, Snapshot, StatusView, ZoneView } from '../net';
import { inShopZone } from '../ui/shopLogic';
import { cooldownAt } from '../ui/skillText';
import type { ProjectileLike } from '../render/frameState';

const SPEED = 330; // px/s
const ATTACK_RANGE = 140;
const ATTACK_EVERY_MS = 900;
const RESPAWN_MS = 6000;

type Listener = (e: never) => void;
type FakeHero = HeroView & { attackTargetId: string; attackingAt: number; castingUntil: number; channelUntil: number; heroId: string };
type FakeProj = ProjectileLike & { vx: number; vy: number; until: number };
interface Pending { at: number; run: () => void }
type FakeEntity = EntityView & { attackingAt?: number };

function blankHero(id: string, defId: string, name: string, team: Team, x: number, y: number, isLocal: boolean): FakeHero {
  return {
    id, kind: 'hero', defId, team, x, y, facing: 0, hp: 600, maxHp: 600, shield: 0, dead: false, statuses: [],
    sessionId: id, name, level: 1, xp: 0, gold: 500, skillPoints: 1,
    skillRanks: [0, 0, 0], cooldownEnds: [0, 0, 0], items: Array<string>(ITEM_SLOTS).fill(''), kills: 0, deaths: 0, assists: 0, cs: 0,
    respawnAt: 0, connected: true, isLocal, attackTargetId: '', attackingAt: -1e9, castingUntil: 0, channelUntil: 0, heroId: defId,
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
  /** Static structures + jungle monsters for visual checks (towers, nexus, camps). */
  private readonly extras: FakeEntity[] = [];
  private ended: Team | '' = '';

  private readonly fxProjectiles: FakeProj[] = [];
  private readonly fakeZones: ZoneView[] = [];
  private readonly pending: Pending[] = [];
  private nextId = 0;
  private shieldUntil = 0;
  private conn: ConnState = 'connected';
  private readonly connListeners = new Set<(s: ConnState) => void>();
  private readonly map: MapDef;
  private readonly grid: CollisionGrid;
  /** Same dev hooks the real net will expose in dev builds. */
  readonly dev = {
    teleport: (x: number, y: number): void => { this.me.x = x; this.me.y = y; },
    setLevel: (n: number): void => {
      this.me.level = n;
      this.me.skillPoints = Math.max(0, n - this.me.skillRanks.reduce((a, b) => a + b, 0));
    },
    resetCooldowns: (): void => { this.me.cooldownEnds = [0, 0, 0]; },
  };

  constructor(map: MapDef, heroId = 'aldric') {
    this.map = map;
    this.grid = buildCollisionGrid(map);
    const spawn = map.bases.blue.heroSpawns[0] ?? { x: 300, y: 300 };
    this.me = blankHero('me', heroId, getHero(heroId)?.name ?? 'Player', 'blue', spawn.x, spawn.y, true);
    this.me.level = 3;
    this.me.gold = 2500;
    this.me.skillRanks = [1, 1, 0];
    this.me.skillPoints = 1;
    const mid = (this.mid = { x: (map.cols * map.tileSize) / 2, y: (map.rows * map.tileSize) / 2 });
    const defs: [string, string, Team][] = [
      ['pyra', 'Pyra', 'blue'], ['elara', 'Elara', 'blue'], ['kael', 'Kael', 'red'], ['nyx', 'Nyx', 'red'], ['grom', 'Grom', 'red'],
    ];
    defs.forEach(([defId, name, team], i) => {
      const h = blankHero(`bot${i}`, defId, name, team, mid.x, mid.y, false);
      h.hp = 200 + i * 90;
      if (i % 2 === 1) h.isBot = true;
      this.bots.push({ h, cx: mid.x + (i - 2) * 120, cy: mid.y + (i % 2) * 150, r: 160 + i * 30, w: 0.5 + i * 0.1, phase: i });
    });
    // Enough minions to stress ~100 entities.
    for (let i = 0; i < 60; i++) {
      const team: Team = i % 2 ? 'red' : 'blue';
      const e: FakeEntity = {
        id: `m${i}`, kind: 'minion', defId: i % 3 === 0 ? 'ranged' : 'melee', team, x: 0, y: 0, facing: 0,
        hp: i % 4 === 0 ? 40 : 300, maxHp: 400, shield: 0, dead: false, statuses: [],
      };
      this.minions.push({ e, cx: mid.x + ((i % 10) - 5) * 120, cy: mid.y + (Math.floor(i / 10) - 3) * 90, r: 40 + (i % 5) * 10, w: 0.6 + (i % 7) * 0.1 });
    }
    this.buildExtras(map, spawn);
    this.me.buffs = [{ id: 'red', endsAt: 1e9 }, { id: 'blue', endsAt: 1e9 }];
    this.me.xp = 150;
    (this.me as { xpLevelStart?: number; xpLevelEnd?: number }).xpLevelStart = 100;
    (this.me as { xpLevelStart?: number; xpLevelEnd?: number }).xpLevelEnd = 260;
    (globalThis as { __fakeNet?: unknown }).__fakeNet = this;
  }

  private buildExtras(map: MapDef, spawn: Vec2): void {
    const mk = (e: Partial<EntityView> & Pick<EntityView, 'id' | 'kind' | 'defId' | 'team' | 'x' | 'y' | 'maxHp'>): void => {
      this.extras.push({ facing: 0, hp: e.maxHp, shield: 0, dead: false, statuses: [], ...e });
    };
    const b = map.bases.blue.nexus;
    const r = map.bases.red.nexus;
    mk({ id: 'blue-nexus', kind: 'nexus', defId: 'core', team: 'blue', x: b.x, y: b.y, maxHp: 5000, radius: 64 });
    mk({ id: 'red-nexus', kind: 'nexus', defId: 'core', team: 'red', x: r.x, y: r.y, maxHp: 5000, radius: 64, invulnerable: true });
    // Enemy towers near the blue spawn: one live (aims at the local hero), one invulnerable, one destroyed.
    mk({ id: 'fake-t1', kind: 'tower', defId: 'outer', team: 'red', x: spawn.x + 480, y: spawn.y - 330, maxHp: 3000, hp: 2100, radius: 24 });
    mk({ id: 'fake-t2', kind: 'tower', defId: 'inner', team: 'red', x: spawn.x + 800, y: spawn.y - 100, maxHp: 3500, radius: 24, invulnerable: true });
    mk({ id: 'fake-t3', kind: 'tower', defId: 'outer', team: 'blue', x: spawn.x + 200, y: spawn.y - 420, maxHp: 3000, hp: 0, dead: true, radius: 24 });
    // Jungle monsters (ids from JUNGLE_CAMPS).
    const base = { x: spawn.x + 100, y: spawn.y - 250 };
    mk({ id: 'fm1', kind: 'monster', defId: 'mon_thu_da_lon', team: 'neutral', x: base.x, y: base.y, maxHp: 420, hp: 300, radius: 30 });
    mk({ id: 'fm2', kind: 'monster', defId: 'mon_thu_da_nho', team: 'neutral', x: base.x + 70, y: base.y + 10, maxHp: 220, radius: 20 });
    mk({ id: 'fm3', kind: 'monster', defId: 'mon_quy_nham_thach', team: 'neutral', x: base.x + 200, y: base.y + 60, maxHp: 1000, radius: 40 });
    mk({ id: 'fm4', kind: 'monster', defId: 'mon_linh_thach_lam', team: 'neutral', x: base.x + 320, y: base.y + 60, maxHp: 900, radius: 40, invulnerable: true });
    // Heralds (one per team) near the middle.
    mk({ id: 'herald-b', kind: 'herald', defId: 'herald', team: 'blue', x: this.mid.x - 260, y: this.mid.y - 120, maxHp: 1500, hp: 1100, radius: 30 });
    mk({ id: 'herald-r', kind: 'herald', defId: 'herald', team: 'red', x: this.mid.x + 260, y: this.mid.y + 120, maxHp: 1500, radius: 30 });
    mk({ id: 'fm5', kind: 'boss', defId: 'mon_boss_vet_nut', team: 'neutral', x: base.x + 520, y: base.y + 100, maxHp: 8000, hp: 6000, radius: 70 });
  }

  /** Dev helper: show the victory / defeat screen. */
  endGame(winner: Team): void {
    this.ended = winner;
    this.emit('gameOver', { winner, durationMs: performance.now() - this.t0 });
  }

  /** Dev helper: fire level-up, gold and announce events to check the HUD. */
  demoEvents(): void {
    this.emit('levelUp', { heroId: 'me', level: this.me.level + 1 });
    this.emit('gold', { heroId: 'me', amount: 45, reason: 'monster' });
    this.emit('announce', { kind: 'towerDestroyed', team: 'red', targetId: 'fake-t1' });
    this.emit('announce', { kind: 'bossSpawned', targetId: 'fm5' });
    this.emit('announce', { kind: 'buffTaken', team: 'blue', actorId: 'me', targetId: 'red' });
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

  /** Dev helper: a multi kill of `n` by the local hero. */
  demoMultiKill(n: number): void {
    for (let i = 1; i <= n; i++) this.emit('death', { unitId: 'bot2', unitKind: 'hero', killerId: 'me', assistIds: [], multiKill: i, ...(i === 1 ? { firstBlood: true } : {}) });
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
      this.walk(me, (dx / d) * SPEED * dt, (dy / d) * SPEED * dt, 16);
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

  private tickSkills(timeMs: number, dt: number): void {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (this.pending[i]!.at <= timeMs) this.pending.splice(i, 1)[0]!.run();
    }
    for (let i = this.fxProjectiles.length - 1; i >= 0; i--) {
      const p = this.fxProjectiles[i]!;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (timeMs >= p.until) this.fxProjectiles.splice(i, 1);
    }
    for (let i = this.fakeZones.length - 1; i >= 0; i--) if (this.fakeZones[i]!.endsAt <= timeMs) this.fakeZones.splice(i, 1);
    if (this.me.shield > 0 && timeMs > this.shieldUntil) this.me.shield = 0;
    if (this.me.castingUntil && this.me.castingUntil <= timeMs) this.me.castingUntil = 0;
    if (this.me.channelUntil && this.me.channelUntil <= timeMs) this.me.channelUntil = 0;
    for (const b of this.bots) b.h.statuses = b.h.statuses.filter((s) => s.endsAt > timeMs);
  }

  /** Same wall collision as the server. */
  private walk(u: Vec2, dx: number, dy: number, radius: number): void {
    const p = moveCircle(this.grid, u, dx, dy, radius);
    u.x = p.x;
    u.y = p.y;
  }

  /** Walks a scripted unit towards its place on its circle; a wall in between holds it back. */
  private follow(u: Vec2, x: number, y: number, radius: number, dt: number): void {
    if (u.x === 0 && u.y === 0) {
      const p = resolveCircle(this.grid, x, y, radius);
      u.x = p.x;
      u.y = p.y;
      return;
    }
    const d = Math.hypot(x - u.x, y - u.y);
    const step = Math.min(d, SPEED * dt);
    if (d > 0) this.walk(u, ((x - u.x) / d) * step, ((y - u.y) / d) * step, radius);
  }

  snapshot(): Snapshot {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const timeMs = now - this.t0;
    const t = timeMs / 1000;
    if (this.me.recallEndsAt && (this.me.dead || this.move.x !== 0 || this.move.y !== 0 || this.lockedId !== '')) this.cancelRecall();
    else if (this.me.recallEndsAt && timeMs >= this.me.recallEndsAt) this.finishRecall();
    if (!this.me.dead) {
      this.walk(this.me, this.move.x * SPEED * dt, this.move.y * SPEED * dt, 16);
    }
    for (const b of this.bots) {
      this.follow(b.h, b.cx + Math.cos(t * b.w + b.phase) * b.r, b.cy + Math.sin(t * b.w + b.phase) * b.r, 16, dt);
      b.h.facing = t * b.w + b.phase + Math.PI / 2;
      if (Math.floor(t / 2 + b.phase) !== Math.floor((t - dt) / 2 + b.phase)) b.h.attackingAt = timeMs;
    }
    for (const m of this.minions) {
      this.follow(m.e, m.cx + Math.cos(t * m.w) * m.r, m.cy + Math.sin(t * m.w) * m.r, 9, dt);
      m.e.facing = t * m.w + Math.PI / 2;
      if (Math.floor(t / 1.5 + m.w * 5) !== Math.floor((t - dt) / 1.5 + m.w * 5)) m.e.attackingAt = timeMs;
    }
    this.tickCombat(timeMs, dt);
    this.tickSkills(timeMs, dt);
    const projectiles: ProjectileLike[] = [0, 1, 2].map((i) => ({
      id: `p${i}`, ownerId: 'bot0', team: 'blue', x: this.mid.x + Math.cos(t * 1.5 + i * 2.1) * 220,
      y: this.mid.y + Math.sin(t * 1.5 + i * 2.1) * 130, angle: t * 1.5 + i * 2.1 + Math.PI / 2, radius: 7, fx: 'orb',
    }));
    return {
      timeMs,
      phase: this.ended ? 'ended' : 'playing',
      winner: this.ended,
      local: this.me,
      roster: this.roster(),
      heroes: [this.me, ...this.bots.map((b) => b.h)],
      units: [...this.minions.map((m) => m.e), ...this.extras],
      zones: this.fakeZones,
      projectiles: [...projectiles, ...this.towerShots(timeMs), ...this.fxProjectiles, ...this.minions.filter((m) => m.e.defId === 'ranged' && !m.e.dead).slice(0, 8).map((m, i) => ({ id: `mp${i}`, ownerId: m.e.id, team: m.e.team, x: m.e.x + Math.cos(t * 2 + i) * 40, y: m.e.y + Math.sin(t * 2 + i) * 20, angle: t * 2 + i, radius: 4, fx: 'minion_ranged' }))],
    } as Snapshot;
  }

  /** Tower bolt flying from the live enemy tower toward the local hero, and its aim state. */
  private towerShots(timeMs: number): ProjectileLike[] {
    const tower = this.extras.find((e) => e.id === 'fake-t1');
    if (!tower) return [];
    const near = Math.hypot(this.me.x - tower.x, this.me.y - tower.y) < 700 && !this.me.dead;
    tower.targetId = near ? 'me' : '';
    if (!near) return [];
    const k = (timeMs % 1000) / 1000;
    const x = tower.x + (this.me.x - tower.x) * k;
    const y = tower.y + (this.me.y - tower.y) * k;
    return [{ id: 'tp0', ownerId: tower.id, team: 'red', x, y, angle: Math.atan2(this.me.y - tower.y, this.me.x - tower.x), radius: 10, fx: 'tower' }];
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
  private now(): number {
    return performance.now() - this.t0;
  }

  private fail(slot: SkillSlot, reason: ServerEvents['castFailed']['reason']): void {
    this.emit('castFailed', { slot, reason });
  }

  cast(msg: CastMsg): void {
    const me = this.me;
    const t = this.now();
    const i = msg.slot - 1;
    if (me.dead) return this.fail(msg.slot, 'dead');
    if ((me.skillRanks[i] ?? 0) <= 0) return this.fail(msg.slot, 'notLearned');
    if ((me.cooldownEnds[i] ?? 0) > t) return this.fail(msg.slot, 'cooldown');
    if (me.statuses.some((st) => st.type === 'silence' && st.endsAt > t)) return this.fail(msg.slot, 'silenced');
    const def = getHero(me.heroId)?.skills[i];
    const rank = me.skillRanks[i]!;
    const cds = [...me.cooldownEnds];
    cds[i] = t + (def ? cooldownAt(def, rank) : 4000);
    me.cooldownEnds = cds;
    me.facing = Math.atan2(msg.point.y - me.y, msg.point.x - me.x);
    this.runSkill(def, rank, msg.point, t);
  }

  private runSkill(def: SkillDef | undefined, rank: number, aim: Vec2, t: number): void {
    const me = this.me;
    const ang = Math.atan2(aim.y - me.y, aim.x - me.x);
    const dir = { x: Math.cos(ang), y: Math.sin(ang) };
    const range = def?.castRange ?? 600;
    const d = Math.min(Math.hypot(aim.x - me.x, aim.y - me.y), range);
    const point = { x: me.x + dir.x * d, y: me.y + dir.y * d };
    const actions: readonly SkillAction[] = def?.actions ?? [{ kind: 'projectile', speed: 1200, range: 700, radius: 20, filter: { team: 'enemy' }, onHit: [] }];
    const skillId = def?.id ?? 'demo';
    const slot = def?.slot ?? 1;
    const cast = def?.castTimeMs ?? 0;
    if (cast > 0) me.castingUntil = t + cast;
    let at = cast;
    const sc = (v: number | readonly number[] | undefined, fallback = 0): number =>
      v === undefined ? fallback : typeof v === 'number' ? v : (v[Math.min(v.length - 1, rank - 1)] ?? fallback);
    const hit = (x: number, y: number, r: number, effects: readonly EffectDef[] | undefined): void => {
      for (const e of effects ?? []) {
        if (e.type !== 'status') continue;
        for (const b of this.bots) {
          if (b.h.team === me.team || Math.hypot(b.h.x - x, b.h.y - y) > r + 30) continue;
          this.addStatus(b.h, { type: e.status, endsAt: this.now() + sc(e.durationMs, 1500) });
        }
      }
    };
    for (const a of actions) {
      const when = at;
      const run = (): void => {
        const from = { x: me.x, y: me.y };
        const id = skillId;
        switch (a.kind) {
          case 'projectile': {
            const pid = `fp${this.nextId++}`;
            this.fxProjectiles.push({ id: pid, ownerId: 'me', team: 'blue', x: from.x, y: from.y, angle: ang, radius: a.radius, fx: id, vx: dir.x * a.speed, vy: dir.y * a.speed, until: this.now() + (a.range / a.speed) * 1000 });
            this.emit('castFx', { casterId: 'me', skillId: id, slot, kind: 'projectile', fx: a.fx, from, speed: a.speed });
            if (a.explode) {
              // Blast at the end of the flight (the real server also explodes on first enemy contact).
              const ex = a.explode;
              const end = { x: from.x + dir.x * a.range, y: from.y + dir.y * a.range };
              this.pending.push({ at: this.now() + (a.range / a.speed) * 1000, run: () => {
                this.emit('castFx', { casterId: 'me', skillId: id, slot, kind: 'circle', fx: a.fx, from: end, to: end, radius: ex.radius });
                hit(end.x, end.y, ex.radius, ex.onHit);
              } });
            }
            break;
          }
          case 'line':
            this.emit('castFx', { casterId: 'me', skillId: id, slot, kind: 'line', fx: a.fx, from, to: { x: from.x + dir.x * a.length, y: from.y + dir.y * a.length }, width: a.width });
            hit(from.x + dir.x * a.length * 0.5, from.y + dir.y * a.length * 0.5, a.length * 0.5, a.onHit);
            break;
          case 'circle': {
            const c = a.at === 'point' ? point : from;
            this.emit('castFx', { casterId: 'me', skillId: id, slot, kind: 'circle', fx: a.fx, from: c, to: c, radius: a.radius });
            hit(c.x, c.y, a.radius, a.onHit);
            break;
          }
          case 'cone':
            this.emit('castFx', { casterId: 'me', skillId: id, slot, kind: 'cone', fx: a.fx, from, to: { x: from.x + dir.x * 100, y: from.y + dir.y * 100 }, radius: a.radius, angleDeg: a.angleDeg });
            hit(from.x + dir.x * a.radius * 0.5, from.y + dir.y * a.radius * 0.5, a.radius * 0.6, a.onHit);
            break;
          case 'dash':
          case 'blink': {
            const dist = a.kind === 'blink' ? a.distance : (a.distance ?? 300);
            const sign = a.kind === 'dash' && a.to === 'awayFromAim' ? -1 : 1;
            const to = { x: from.x + dir.x * Math.min(dist, Math.max(d, 80)) * sign, y: from.y + dir.y * Math.min(dist, Math.max(d, 80)) * sign };
            this.emit('castFx', { casterId: 'me', skillId: id, slot, kind: a.kind, from, to, durationMs: 260 });
            me.x = to.x;
            me.y = to.y;
            break;
          }
          case 'delay':
            if (a.telegraph) this.emit('castFx', { casterId: 'me', skillId: id, slot, kind: 'delay', from: point, to: point, radius: a.telegraph.radius, durationMs: a.ms });
            break;
          case 'zone': {
            const shape = a.shape;
            const dur = sc(a.durationMs, 3000);
            const base = { id: `fz${this.nextId++}`, ownerId: 'me', team: 'blue' as const, skillId: id, x: point.x, y: point.y, endsAt: this.now() + dur };
            this.fakeZones.push(
              shape.type === 'circle'
                ? { ...base, ...(a.fx ? { fx: a.fx } : {}), shape: 'circle', radius: shape.radius, length: 0, width: 0, angle: 0 }
                : { ...base, shape: 'rect', radius: 0, length: shape.length, width: shape.width, angle: shape.orientation === 'acrossAim' ? ang + Math.PI / 2 : ang },
            );
            for (const g of a.groups) hit(point.x, point.y, shape.type === 'circle' ? shape.radius : shape.length / 2, g.whileInside);
            break;
          }
          case 'self':
            for (const e of a.effects) if (e.type === 'shield') { me.shield = sc(e.amount.base, 80); this.shieldUntil = this.now() + 4000; }
            this.emit('castFx', { casterId: 'me', skillId: id, slot, kind: 'self', from, radius: 60 });
            break;
          case 'channel': {
            me.channelUntil = this.now() + a.durationMs;
            // Fake tracers for projectile ticks (about 8 per second).
            const shot = (a.onTick ?? []).find((x) => x.kind === 'projectile');
            const last = (a.onComplete ?? []).find((x) => x.kind === 'projectile');
            if (last && last.kind === 'projectile') {
              this.pending.push({ at: this.now() + a.durationMs, run: () => {
                const o = { x: me.x, y: me.y };
                this.fxProjectiles.push({ id: `fp${this.nextId++}`, ownerId: 'me', team: 'blue', x: o.x, y: o.y, angle: ang, radius: last.radius, fx: id, vx: dir.x * last.speed, vy: dir.y * last.speed, until: this.now() + (last.range / last.speed) * 1000 });
                this.emit('castFx', { casterId: 'me', skillId: id, slot, kind: 'projectile', fx: last.fx, from: o, to: { x: o.x + dir.x * 100, y: o.y + dir.y * 100 }, speed: last.speed });
              } });
            }
            if (shot && shot.kind === 'projectile') {
              for (let k = 1; k * 120 < a.durationMs; k++) {
                this.pending.push({ at: this.now() + k * 120, run: () => {
                  const o = { x: me.x, y: me.y };
                  this.fxProjectiles.push({ id: `fp${this.nextId++}`, ownerId: 'me', team: 'blue', x: o.x, y: o.y, angle: ang, radius: shot.radius, fx: id, vx: dir.x * shot.speed, vy: dir.y * shot.speed, until: this.now() + (shot.range / shot.speed) * 1000 });
                  this.emit('castFx', { casterId: 'me', skillId: id, slot, kind: 'projectile', fx: shot.fx, from: o, speed: shot.speed });
                } });
              }
            }
            break;
          }
          default:
            break;
        }
        // Shields from shape onCaster / leaps etc. are server business; the fake only shows one for demo.
      };
      if (a.kind === 'delay') at += a.ms;
      if (when <= 0) run();
      else this.pending.push({ at: t + when, run });
    }
    if (def && /khiên|shield/i.test(def.description)) { me.shield = 90; this.shieldUntil = t + 4000; }
  }

  private addStatus(h: FakeHero, st: StatusView): void {
    h.statuses = [...h.statuses.filter((x) => x.type !== st.type), st];
  }

  levelSkill(slot: SkillSlot): void {
    const me = this.me;
    const i = slot - 1;
    const rank = me.skillRanks[i] ?? 0;
    if (me.skillPoints <= 0 || rank >= SKILL_MAX_RANK[slot]) return;
    if (slot === 3 && me.level < (rank === 0 ? 4 : 8)) return;
    const r = [...me.skillRanks];
    r[i] = rank + 1;
    me.skillRanks = r;
    me.skillPoints -= 1;
  }
  private cancelRecall(): void {
    this.me.recallStartAt = 0;
    this.me.recallEndsAt = 0;
  }

  private finishRecall(): void {
    const sp = this.map.bases.blue.heroSpawns[0] ?? this.map.bases.blue.fountain;
    this.me.x = sp.x;
    this.me.y = sp.y;
    this.cancelRecall();
  }

  recall(): void {
    if (this.me.dead || this.me.recallEndsAt) return;
    const t = this.now();
    this.me.recallStartAt = t;
    this.me.recallEndsAt = t + RECALL_MS;
  }

  buy(itemId: string): void {
    const me = this.me;
    const item = getItem(itemId);
    const fail = (reason: ServerEvents['shop']['reason']): void => this.emit('shop', { heroId: me.id, action: 'buy', ok: false, itemId, slot: -1, gold: me.gold, reason });
    if (!item) return fail('unknownItem');
    if (!me.dead && !inShopZone(me.x, me.y, this.map, 'blue')) return fail('range');
    if (item.passive && me.items.includes(itemId)) return fail('duplicate');
    const slot = me.items.findIndex((x) => !x);
    if (slot < 0) return fail('slots');
    if (me.gold < item.cost) return fail('gold');
    me.gold -= item.cost;
    const items = [...me.items];
    items[slot] = itemId;
    me.items = items;
    this.emit('shop', { heroId: me.id, action: 'buy', ok: true, itemId, slot, gold: me.gold });
  }

  sell(slot: number): void {
    const me = this.me;
    const id = me.items[slot] ?? '';
    if (!id) {
      this.emit('shop', { heroId: me.id, action: 'sell', ok: false, itemId: '', slot, gold: me.gold, reason: 'emptySlot' });
      return;
    }
    me.gold += Math.floor((getItem(id)?.cost ?? 0) * SELL_REFUND_RATIO);
    const items = [...me.items];
    items[slot] = '';
    me.items = items;
    this.emit('shop', { heroId: me.id, action: 'sell', ok: true, itemId: id, slot, gold: me.gold });
  }

  /** Scoreboard: every hero, one enemy marked as hidden and one disconnected ally. */
  private roster(): RosterEntry[] {
    const mk = (h: FakeHero, visible: boolean, over: Partial<RosterEntry> = {}): RosterEntry => ({
      id: h.id, sessionId: h.sessionId, name: h.name, team: h.team as Team, heroId: h.heroId, level: h.level, kills: h.kills, deaths: h.deaths,
      assists: h.assists, cs: h.cs ?? 0, items: h.items, dead: h.dead, respawnAt: h.respawnAt, isBot: !!h.isBot, connected: h.connected,
      isLocal: h.isLocal, visible, ...over,
    });
    const out = [mk(this.me, true, { kills: 3, deaths: 1, assists: 2, cs: 41 })];
    this.bots.forEach((b, i) => out.push(mk(b.h, i !== 4, { kills: i, deaths: 1, assists: i % 3, cs: 10 * i, level: 2 + i, ...(i === 1 ? { connected: false, isBot: false } : {}) })));
    return out;
  }

  /** Dev helper: simulate a connection state (shows the reconnect / closed overlay). */
  setConn(state: ConnState): void {
    this.conn = state;
    for (const cb of this.connListeners) cb(state);
  }

  get connection(): ConnState {
    return this.conn;
  }
  selectHero(_heroId: string): void {}

  on<K extends keyof ServerEvents>(type: K, cb: (event: ServerEvents[K]) => void): () => void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(cb as Listener);
    return () => { set.delete(cb as Listener); };
  }
  onConnectionChange(cb: (state: ConnState) => void): () => void {
    this.connListeners.add(cb);
    return () => { this.connListeners.delete(cb); };
  }
  async leave(): Promise<void> {}
}
