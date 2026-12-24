/*
 * Bots on the 3-lane rift: roles by spawn index (top / mid / bot / jungle / bot), grid pathfinding
 * through the jungle walls and rocks, jungle farming (jungler route, laner taking a nearby camp,
 * leash reset handling, no solo boss) and a 5v5 smoke run with nobody stuck.
 */
import { FOUNTAIN_RADIUS, HEROES, RIFT_MAP, TICK_MS, isWalkableAt, type HeroDef, type Team } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { resetCamp } from '../systems/jungle';
import type { SimEvent } from '../types';
import { World } from '../World';
import { botRole } from './heroBot';
import { campSide } from './camps';
import { NavFollower, navGrid } from './pathfind';

const DEFS = HEROES as Readonly<Record<string, HeroDef>>;
const HERO_IDS = Object.keys(DEFS).sort();
/** A sturdy melee hero for jungle tests (fighter class when available). */
const FIGHTER = HERO_IDS.find((id) => DEFS[id]!.heroClass === 'fighter') ?? HERO_IDS[0]!;

function rift(opts: { seed?: number; minions?: boolean; camps?: boolean } = {}): World {
  return new World({
    map: RIFT_MAP,
    seed: opts.seed ?? 4,
    heroDefs: DEFS,
    minions: opts.minions ?? false,
    ...(opts.camps === false ? { campDefs: {} } : {}),
  });
}

function run(w: World, ticks: number, events?: SimEvent[]): void {
  for (let i = 0; i < ticks; i++) {
    w.step();
    const e = w.drainEvents();
    if (events) events.push(...e);
  }
}

const sec = (s: number) => Math.round((s * 1000) / TICK_MS);

describe('bot roles', () => {
  it('5 per team: 0 top, 1 mid, 2 bot, 3 jungle, 4 bot (same for both teams)', () => {
    const w = rift();
    for (let i = 0; i < 10; i++) {
      const h = w.addHero({ id: `h${i}`, team: i % 2 ? 'red' : 'blue', heroId: HERO_IDS[i % HERO_IDS.length]! });
      w.addBot(h.id);
    }
    for (const team of ['blue', 'red'] as const) {
      const bots = [...w.bots.values()].filter((b) => w.heroes.get(b.heroId)!.team === team);
      const bySpawn = new Map(bots.map((b) => [w.heroes.get(b.heroId)!.spawnIndex, b]));
      expect([0, 1, 2, 3, 4].map((i) => bySpawn.get(i)!.role)).toEqual(['lane', 'lane', 'lane', 'jungle', 'lane']);
      expect([0, 1, 2, 4].map((i) => bySpawn.get(i)!.lane)).toEqual(['top', 'mid', 'bot', 'bot']);
    }
  });

  it('fewer heroes: lanes first, then the jungle; no camps → no jungler; options override', () => {
    const w = rift();
    expect([0, 1, 2, 3].map((i) => botRole(w, i).role)).toEqual(['lane', 'lane', 'lane', 'jungle']);
    const noCamps = rift({ camps: false });
    expect([0, 1, 2, 3, 4].map((i) => botRole(noCamps, i))).toEqual([
      { role: 'lane', lane: 'top' },
      { role: 'lane', lane: 'mid' },
      { role: 'lane', lane: 'bot' },
      { role: 'lane', lane: 'bot' },
      { role: 'lane', lane: 'mid' },
    ]);
    const h = w.addHero({ id: 'x', team: 'blue', heroId: FIGHTER });
    expect(w.addBot(h.id, { lane: 'bot' }).role).toBe('lane');
    const h2 = w.addHero({ id: 'y', team: 'blue', heroId: FIGHTER });
    const j = w.addBot(h2.id, { role: 'jungle' });
    expect(j.role).toBe('jungle');
  });
});

describe('bot pathfinding', () => {
  it('finds a clear, smoothed path from each fountain to every camp', () => {
    const w = rift({ camps: false });
    const grid = navGrid(w);
    for (const team of ['blue', 'red'] as const) {
      const from = RIFT_MAP.bases[team].fountain;
      for (const camp of RIFT_MAP.camps) {
        const path = grid.findPath(from, camp.pos, 28, team);
        expect(path, camp.id).not.toBeNull();
        const end = path![path!.length - 1]!;
        expect(Math.hypot(end.x - camp.pos.x, end.y - camp.pos.y), camp.id).toBeLessThan(80);
        let prev = from;
        for (const p of path!) {
          expect(isWalkableAt(RIFT_MAP, p.x, p.y)).toBe(true);
          expect(grid.lineClear(prev, p, 28), `${team} → ${camp.id}`).toBe(true);
          prev = p;
        }
        // string pulling keeps paths short: far fewer corners than tiles walked
        expect(path!.length).toBeLessThan(16);
      }
    }
  });

  it('a hero driven by NavFollower walks from its fountain to every camp (walls and rocks in the way)', () => {
    const w = rift({ camps: false });
    const h = w.addHero({ id: 'walker', team: 'blue', heroId: FIGHTER });
    const nav = new NavFollower();
    let seq = 0;
    for (const team of ['blue', 'red'] as const) {
      for (const camp of RIFT_MAP.camps) {
        w.devTeleport('walker', RIFT_MAP.bases[team].fountain);
        nav.invalidate();
        let arrived = false;
        for (let t = 0; t < sec(30) && !arrived; t++) {
          const p = nav.next(w, h, camp.pos);
          const dx = p.x - h.x;
          const dy = p.y - h.y;
          const d = Math.hypot(dx, dy) || 1;
          w.enqueueInput('walker', { seq: ++seq, move: { x: dx / d, y: dy / d }, aim: p });
          w.step();
          w.drainEvents();
          arrived = Math.hypot(h.x - camp.pos.x, h.y - camp.pos.y) < 120;
        }
        expect(arrived, `${team} fountain → ${camp.id}`).toBe(true);
      }
    }
  });
});

describe('bot jungling', () => {
  function jungler(team: Team = 'blue', seed = 4) {
    const w = rift({ seed });
    const h = w.addHero({ id: 'j', team, heroId: FIGHTER });
    const bot = w.addBot(h.id, { role: 'jungle' });
    return { w, h, bot };
  }

  it('the jungler clears its own camps in a route within 5 minutes, without leash resets, deaths or getting stuck', () => {
    const { w, h, bot } = jungler();
    const events: SimEvent[] = [];
    const hitCamps = new Set<string>();
    for (let t = 0; t < sec(300); t++) {
      w.step();
      for (const e of w.drainEvents()) {
        if (e.type === 'damage' && e.data.sourceId === 'j') {
          const camp = w.camps.find((c) => c.alive.includes(e.data.targetId));
          if (camp) hitCamps.add(camp.id);
        }
        if (e.type === 'death') events.push(e);
      }
      if (t % 20 === 0) expect(isWalkableAt(RIFT_MAP, h.x, h.y)).toBe(true);
    }
    expect(bot.stats.camps).toBeGreaterThanOrEqual(5);
    expect(events.filter((e) => e.type === 'death' && e.data.unitId === 'j')).toHaveLength(0);
    expect(bot.stats.campResets).toBe(0);
    expect(bot.stats.stuckLong).toBe(0);
    // own side only at low level, never the boss alone
    for (const id of hitCamps) {
      const camp = w.camps.find((c) => c.id === id)!;
      expect(camp.def.kind).not.toBe('boss');
      if (h.level < 7) expect(campSide(w, camp), id).toBe('blue');
    }
    expect(h.level).toBeGreaterThanOrEqual(4);
  });

  it('red jungler mirrors it on the red side', () => {
    const { w, h, bot } = jungler('red', 9);
    run(w, sec(180));
    expect(bot.stats.camps).toBeGreaterThanOrEqual(3);
    expect(h.dead).toBe(false);
  });

  it('does not take the boss alone even at a high level', () => {
    const { w, h } = jungler('blue', 6);
    w.setLevel(h, 12);
    const events: SimEvent[] = [];
    // boss is up from BOSS first spawn; run well past it
    run(w, sec(60 * 9), events);
    const boss = w.camps.find((c) => c.def.kind === 'boss')!;
    const bossIds = new Set(boss.alive);
    expect(bossIds.size).toBeGreaterThan(0);
    expect(events.some((e) => e.type === 'damage' && e.data.sourceId === 'j' && bossIds.has(e.data.targetId))).toBe(false);
  });

  it('drops a camp as soon as it resets (leash) and leaves it alone for a while', () => {
    const { w, h, bot } = jungler();
    // fight until a camp is engaged
    let tries = 0;
    while (tries++ < sec(120)) {
      run(w, 1);
      const camp = w.camps.find((c) => c.id === bot.campId);
      if (camp && camp.aggro.has(h.id)) break;
    }
    const camp = w.camps.find((c) => c.id === bot.campId)!;
    expect(camp.aggro.has(h.id)).toBe(true);
    resetCamp(w, camp);
    run(w, 2);
    expect(bot.campId).not.toBe(camp.id);
    expect(bot.stats.campResets).toBe(1);
    const events: SimEvent[] = [];
    run(w, sec(5), events);
    expect(events.some((e) => e.type === 'damage' && e.data.sourceId === 'j' && camp.alive.includes(e.data.targetId))).toBe(false);
    expect(h.attackTargetId === '' || !camp.alive.includes(h.attackTargetId)).toBe(true);
  });

  it('a laner with no wave takes a nearby own-side camp, then walks back to its lane', () => {
    const w = rift({ seed: 8 });
    const h = w.addHero({ id: 'top', team: 'blue', heroId: FIGHTER });
    const bot = w.addBot(h.id, { lane: 'top' });
    expect(bot.role).toBe('lane');
    let campSeen = '';
    for (let t = 0; t < sec(120) && bot.stats.camps === 0; t++) {
      run(w, 1);
      if (bot.campId) campSeen = bot.campId;
    }
    expect(bot.stats.camps).toBe(1);
    const camp = w.camps.find((c) => c.id === campSeen)!;
    expect(campSide(w, camp)).toBe('blue');
    expect(camp.def.kind).not.toBe('boss');
    // back on the lane near its outer tower afterwards (camp respawns take a minute)
    run(w, sec(20));
    const tower = [...w.npcs.values()].find((n) => n.id === 'blue-top-outer')!;
    expect(Math.hypot(h.x - tower.x, h.y - tower.y)).toBeLessThan(500);
    expect(bot.campId).toBe('');
  });

  it('a laner leaves the camps alone while its lane has a wave', () => {
    const w = new World({ map: RIFT_MAP, seed: 8, heroDefs: DEFS, minions: ['blue'] });
    const h = w.addHero({ id: 'top', team: 'blue', heroId: FIGHTER });
    const bot = w.addBot(h.id, { lane: 'top' });
    const events: SimEvent[] = [];
    run(w, sec(90), events);
    expect(bot.stats.camps).toBe(0);
    expect(events.some((e) => e.type === 'damage' && e.data.sourceId === 'top' && w.npcs.get(e.data.targetId)?.kind === 'monster')).toBe(false);
  });
});

describe('5v5 bots on the rift', () => {
  it('play 4 minutes: everyone on walkable ground, junglers farm, nobody stuck for long', { timeout: 60_000 }, () => {
    const w = new World({ map: RIFT_MAP, seed: 12, heroDefs: DEFS });
    for (let i = 0; i < 10; i++) {
      const h = w.addHero({ id: `b${i}`, team: i % 2 ? 'red' : 'blue', heroId: HERO_IDS[Math.floor(i / 2) % HERO_IDS.length]! });
      w.addBot(h.id);
    }
    for (let t = 0; t < sec(240); t++) {
      w.step();
      w.drainEvents();
      if (t % 20 === 0) {
        for (const h of w.heroes.values()) {
          if (h.motion) continue;
          expect(isWalkableAt(RIFT_MAP, h.x, h.y), h.id).toBe(true);
        }
      }
    }
    const bots = [...w.bots.values()];
    for (const b of bots) expect(b.stats.stuckLong, b.heroId).toBe(0);
    const junglers = bots.filter((b) => b.role === 'jungle');
    expect(junglers).toHaveLength(2);
    for (const j of junglers) expect(j.stats.camps, j.heroId).toBeGreaterThanOrEqual(3);
    // nobody stays at the fountain: a bot that is there right now (healed, respawned) walks out within 15 s
    const waiting = new Set(bots.map((b) => b.heroId));
    for (let t = 0; t < sec(15) && waiting.size > 0; t++) {
      for (const id of waiting) {
        const h = w.heroes.get(id)!;
        const f = RIFT_MAP.bases[h.team].fountain;
        if (h.dead || Math.hypot(h.x - f.x, h.y - f.y) > FOUNTAIN_RADIUS) waiting.delete(id);
      }
      w.step();
      w.drainEvents();
    }
    expect([...waiting]).toEqual([]);
  });
});
