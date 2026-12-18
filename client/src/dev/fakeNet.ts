import type { AttackMsg, CastMsg, ServerEvents, SkillSlot, Team, Vec2, MapDef } from '@rift/shared';
import type { EntityView, GameNet, HeroView, Snapshot } from '../net';

const SPEED = 330; // px/s

function blankHero(id: string, defId: string, name: string, team: Team, x: number, y: number, isLocal: boolean): HeroView {
  return {
    id, kind: 'hero', defId, team, x, y, facing: 0, hp: 600, maxHp: 600, shield: 0, dead: false, statuses: [],
    sessionId: id, name, level: 1, xp: 0, gold: 500, skillPoints: 1,
    skillRanks: [0, 0, 0], cooldownEnds: [0, 0, 0], items: [], kills: 0, deaths: 0, assists: 0,
    respawnAt: 0, connected: true, isLocal,
  };
}

/** Offline GameNet: local hero moves by input, a few fake heroes/minions walk circles. */
export class FakeGameNet implements GameNet {
  readonly roomId = 'fake-room';
  readonly sessionId = 'me';
  readonly team: Team | null = 'blue';
  readonly pingMs = 42;

  private readonly me: HeroView;
  private readonly bots: { h: HeroView; cx: number; cy: number; r: number; w: number; phase: number }[] = [];
  private readonly minions: { e: EntityView; cx: number; cy: number; r: number; w: number }[] = [];
  private readonly towers: EntityView[] = [];
  private move: Vec2 = { x: 0, y: 0 };
  private last = performance.now();
  private t0 = performance.now();

  constructor(map: MapDef) {
    const spawn = map.bases.blue.heroSpawns[0] ?? { x: 300, y: 300 };
    this.me = blankHero('me', 'aldric', 'Player', 'blue', spawn.x, spawn.y, true);
    const mid = { x: (map.cols * map.tileSize) / 2, y: (map.rows * map.tileSize) / 2 };
    const defs: [string, string, Team][] = [
      ['pyra', 'Pyra', 'blue'], ['elara', 'Elara', 'blue'], ['kael', 'Kael', 'red'], ['nyx', 'Nyx', 'red'], ['grom', 'Grom', 'red'],
    ];
    defs.forEach(([defId, name, team], i) => {
      const h = blankHero(`bot${i}`, defId, name, team, mid.x, mid.y, false);
      h.maxHp = 600; h.hp = 200 + i * 90;
      this.bots.push({ h, cx: mid.x + (i - 2) * 120, cy: mid.y + (i % 2) * 150, r: 160 + i * 30, w: 0.5 + i * 0.1, phase: i });
    });
    // Enough minions to stress ~100 entities.
    for (let i = 0; i < 60; i++) {
      const team: Team = i % 2 ? 'red' : 'blue';
      const e: EntityView = {
        id: `m${i}`, kind: 'minion', defId: 'melee', team, x: 0, y: 0, facing: 0,
        hp: 300, maxHp: 400, shield: 0, dead: false, statuses: [],
      };
      this.minions.push({ e, cx: mid.x + ((i % 10) - 5) * 120, cy: mid.y + (Math.floor(i / 10) - 3) * 90, r: 40 + (i % 5) * 10, w: 0.6 + (i % 7) * 0.1 });
    }
    for (const team of ['blue', 'red'] as const) {
      const n = map.bases[team].nexus;
      this.towers.push({
        id: `nexus-${team}`, kind: 'nexus', defId: 'nexus', team, x: n.x, y: n.y, facing: 0,
        hp: 5000, maxHp: 5000, shield: 0, dead: false, statuses: [],
      });
    }
  }

  snapshot(): Snapshot {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const t = (now - this.t0) / 1000;
    this.me.x += this.move.x * SPEED * dt;
    this.me.y += this.move.y * SPEED * dt;
    for (const b of this.bots) {
      b.h.x = b.cx + Math.cos(t * b.w + b.phase) * b.r;
      b.h.y = b.cy + Math.sin(t * b.w + b.phase) * b.r;
      b.h.facing = t * b.w + b.phase + Math.PI / 2;
    }
    for (const m of this.minions) {
      m.e.x = m.cx + Math.cos(t * m.w) * m.r;
      m.e.y = m.cy + Math.sin(t * m.w) * m.r;
    }
    return {
      timeMs: now - this.t0,
      phase: 'playing',
      winner: '',
      local: this.me,
      heroes: [this.me, ...this.bots.map((b) => b.h)],
      units: [...this.minions.map((m) => m.e), ...this.towers],
      zones: [],
    };
  }

  setInput(move: Vec2, aim: Vec2): void {
    this.move = move;
    this.me.facing = Math.atan2(aim.y - this.me.y, aim.x - this.me.x);
  }

  attack(_msg: AttackMsg): void {}
  stopAttack(): void {}
  cast(_msg: CastMsg): void {}
  levelSkill(_slot: SkillSlot): void {}
  recall(): void {}
  buy(_itemId: string): void {}
  sell(_slot: number): void {}
  selectHero(_heroId: string): void {}

  on<K extends keyof ServerEvents>(_type: K, _cb: (event: ServerEvents[K]) => void): () => void {
    return () => {};
  }
  onConnectionChange(_cb: (state: 'connected' | 'reconnecting' | 'closed') => void): () => void {
    return () => {};
  }
  async leave(): Promise<void> {}
}
