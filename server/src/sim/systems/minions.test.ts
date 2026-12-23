/*
 * T5.1 – lane minions: waves (timing, count, layout), lane walking + pushing towers in protection
 * order, tower priority on real minions, call for help, last-hit gold and shared XP, ranged shots.
 */
import {
  MINION_FIRST_WAVE_MS,
  MINION_GOLD,
  MINION_STATS,
  MINION_WAVE,
  MINION_WAVE_INTERVAL_MS,
  MINION_XP,
  RIFT_MAP,
  TICK_MS,
  XP_SHARE_RADIUS,
  isWalkableAt,
  type MapDef,
} from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { ofType, put, tough } from '../fixtures/skillKit';
import { TEST_MAP, tileCenter } from '../fixtures/testMap';
import { MINION_PROJECTILE_FX } from '../tuning';
import type { SimEvent, SimNpc } from '../types';
import { World } from '../World';
import { spawnMinion } from './minions';

const minionsOf = (w: World) => [...w.npcs.values()].filter((n) => n.kind === 'minion');

function collect(w: World, n: number, events: SimEvent[] = []): SimEvent[] {
  for (let i = 0; i < n; i++) {
    w.step();
    events.push(...w.drainEvents());
  }
  return events;
}

describe('minion waves', () => {
  it('first wave at MINION_FIRST_WAVE_MS, then every MINION_WAVE_INTERVAL_MS, 3 melee + 1 ranged per lane per team', () => {
    const w = new World({ map: RIFT_MAP, seed: 1, campDefs: {} });
    expect(w.minionsEnabled).toBe(true);
    while (w.timeMs < MINION_FIRST_WAVE_MS) w.step();
    expect(minionsOf(w)).toHaveLength(0);
    w.step(); // the tick at MINION_FIRST_WAVE_MS
    const first = minionsOf(w);
    const perSide = MINION_WAVE.melee + MINION_WAVE.ranged;
    expect(first).toHaveLength(RIFT_MAP.lanes.length * 2 * perSide);
    for (const team of ['blue', 'red'] as const) {
      for (const lane of RIFT_MAP.lanes) {
        const group = first.filter((m) => m.team === team && m.minion!.lane === lane.id);
        expect(group.filter((m) => m.defId === 'melee')).toHaveLength(MINION_WAVE.melee);
        expect(group.filter((m) => m.defId === 'ranged')).toHaveLength(MINION_WAVE.ranged);
        const spawn = RIFT_MAP.bases[team].minionSpawn[lane.id];
        for (const m of group) {
          expect(Math.hypot(m.x - spawn.x, m.y - spawn.y)).toBeLessThan(250);
          expect(isWalkableAt(RIFT_MAP, m.x, m.y)).toBe(true);
          expect(m.hp).toBe(MINION_STATS[m.defId as 'melee'].maxHp);
        }
      }
    }
    const seen = new Set(first.map((m) => m.id));
    while (w.timeMs < MINION_FIRST_WAVE_MS + MINION_WAVE_INTERVAL_MS) w.step();
    expect(minionsOf(w).filter((m) => !seen.has(m.id))).toHaveLength(0);
    w.step();
    expect(minionsOf(w).filter((m) => !seen.has(m.id))).toHaveLength(first.length);
    expect(w.waveCount).toBe(2);
  });

  it('maps without towers (sandboxes) spawn no minions unless asked', () => {
    const w = new World({ map: TEST_MAP });
    expect(w.minionsEnabled).toBe(false);
    expect(new World({ map: TEST_MAP, minions: ['red'] }).minionTeams).toEqual(['red']);
  });
});

describe('minions push lanes', () => {
  it('unopposed minions walk their three lanes and destroy every enemy outer tower (inner ones only after)', () => {
    const w = new World({ map: RIFT_MAP, seed: 5, campDefs: {}, minions: ['blue'] });
    const events = collect(w, (8 * 60_000) / TICK_MS);
    const destroyed = ofType(events, 'announce').filter((e) => e.data.kind === 'towerDestroyed').map((e) => e.data.targetId);
    expect(destroyed).toEqual(expect.arrayContaining(['red-top-outer', 'red-mid-outer', 'red-bot-outer']));
    // protection order: no damage lands on an inner tower before the outer tower of its lane fell
    for (const lane of ['top', 'mid', 'bot']) {
      const outerDeath = events.findIndex((e) => e.type === 'death' && e.data.unitId === `red-${lane}-outer`);
      const firstInnerHit = events.findIndex((e) => e.type === 'damage' && e.data.targetId === `red-${lane}-inner`);
      if (firstInnerHit >= 0) expect(firstInnerHit).toBeGreaterThan(outerDeath);
    }
    const minionHits = ofType(events, 'damage').filter((e) => e.data.source === 'minion' && e.data.targetId === 'red-top-outer');
    expect(minionHits.length).toBeGreaterThan(0);
    // still on walkable ground, never attacking blue (own) units
    for (const m of minionsOf(w)) expect(isWalkableAt(RIFT_MAP, m.x, m.y)).toBe(true);
    expect(ofType(events, 'damage').some((e) => e.data.source === 'minion' && w.npcs.get(e.data.targetId)?.team === 'blue')).toBe(false);
  });
});

/** TEST_MAP + one red outer tower in the middle of the open bottom row. */
const TOWER_MAP: MapDef = {
  ...TEST_MAP,
  id: 'test-minion-tower',
  towers: [{ id: 'red-bot-outer', team: 'red', lane: 'bot', tier: 'outer', pos: tileCenter(20, 16) }],
};
const BOT_LANE = TEST_MAP.lanes.find((l) => l.id === 'bot')!;

function towerWorld() {
  const w = new World({ map: TOWER_MAP, seed: 2, campDefs: {}, minions: false });
  // tiny map: the nexus would reach the test positions
  for (const n of w.npcs.values()) if (n.kind === 'nexus') n.structure!.damage = 0;
  return w;
}

describe('towers vs minions', () => {
  it('a tower shoots the minion before a closer hero, then switches to a hero hitting an allied hero', () => {
    const w = towerWorld();
    const tower = w.npcs.get('red-bot-outer')!;
    const blue = w.addHero({ id: 'blue', team: 'blue', heroClass: 'fighter' });
    const red = w.addHero({ id: 'red', team: 'red', heroClass: 'fighter' });
    tough(blue);
    tough(red);
    put(blue, tower.x - 150, tower.y);
    put(red, tower.x - 270, tower.y - 60);
    const m = spawnMinion(w, 'blue', BOT_LANE, 'melee', { x: tower.x - 400, y: tower.y });
    m.stats = { ...m.stats, maxHp: 1e6 };
    m.hp = 1e6;
    const events = collect(w, 20);
    const shots = ofType(events, 'damage').filter((e) => e.data.source === 'tower');
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((e) => e.data.targetId === m.id)).toBe(true);
    // the blue hero attacks the red hero inside tower range → the tower switches to him
    w.enqueueAttack('blue', { targetId: 'red' });
    const later = collect(w, 60);
    expect(ofType(later, 'damage').some((e) => e.data.source === 'tower' && e.data.targetId === 'blue')).toBe(true);
  });

  it('minions attack enemy minions first and answer a call for help against an enemy hero', () => {
    const w = towerWorld();
    const blueHero = w.addHero({ id: 'bh', team: 'blue', heroClass: 'fighter' });
    const redHero = w.addHero({ id: 'rh', team: 'red', heroClass: 'fighter' });
    tough(blueHero);
    tough(redHero);
    const y = tileCenter(0, 14).y;
    put(blueHero, 300, y);
    put(redHero, 420, y);
    const bm = spawnMinion(w, 'blue', BOT_LANE, 'melee', { x: 250, y: y - 60 });
    const rm = spawnMinion(w, 'red', BOT_LANE, 'melee', { x: 380, y: y - 60 });
    bm.stats = { ...bm.stats, maxHp: 1e6 };
    bm.hp = 1e6;
    rm.stats = { ...rm.stats, maxHp: 1e6 };
    rm.hp = 1e6;
    collect(w, 2);
    expect(bm.targetId).toBe(rm.id);
    // red hero hits the blue hero → the blue minion goes for the red hero
    w.enqueueAttack('rh', { targetId: 'bh' });
    const events = collect(w, 30);
    expect(bm.targetId).toBe('rh');
    expect(ofType(events, 'damage').some((e) => e.data.source === 'minion' && e.data.sourceId === bm.id && e.data.targetId === 'rh')).toBe(true);
  });

  it('ranged minions fire homing shots (fx minion_ranged), never at neutral monsters', () => {
    const w = towerWorld();
    const y = tileCenter(0, 14).y;
    const r = spawnMinion(w, 'blue', BOT_LANE, 'ranged', { x: 300, y });
    const target = spawnMinion(w, 'red', BOT_LANE, 'melee', { x: 300 + 400, y });
    target.minion!.path = [{ x: target.x, y: target.y }]; // stand still
    target.stats = { ...target.stats, maxHp: 1e6, ad: 0 };
    target.hp = 1e6;
    r.minion!.path = [{ x: r.x, y: r.y }];
    let fx = '';
    const events: SimEvent[] = [];
    for (let i = 0; i < 40; i++) {
      w.step();
      events.push(...w.drainEvents());
      for (const p of w.projectiles.values()) if (p.ownerId === r.id) fx = p.fx;
    }
    expect(fx).toBe(MINION_PROJECTILE_FX);
    const hits = ofType(events, 'damage').filter((e) => e.data.sourceId === r.id);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits[0]!.data.source).toBe('minion');
    expect(hits[0]!.data.amount).toBeCloseTo(MINION_STATS.ranged.ad, 5);
    // a neutral monster right next to it is ignored
    const w2 = towerWorld();
    const r2 = spawnMinion(w2, 'blue', BOT_LANE, 'ranged', { x: 300, y });
    r2.minion!.path = [{ x: r2.x, y: r2.y }];
    const monster: SimNpc = { ...r2, id: 'mx', kind: 'monster', team: 'neutral', minion: undefined, x: 450, statuses: [], hooks: [] };
    delete (monster as { minion?: unknown }).minion;
    w2.npcs.set('mx', monster);
    const ev2 = collect(w2, 30);
    expect(r2.targetId).not.toBe('mx');
    expect(ofType(ev2, 'damage').some((e) => e.data.targetId === 'mx')).toBe(false);
  });
});

describe('minion rewards', () => {
  it('last hit gives MINION_GOLD to the killer; MINION_XP is split among enemy heroes within XP_SHARE_RADIUS', () => {
    const w = towerWorld();
    const killer = w.addHero({ id: 'k', team: 'blue', heroClass: 'marksman' });
    const near = w.addHero({ id: 'n', team: 'blue', heroClass: 'fighter' });
    const far = w.addHero({ id: 'f', team: 'blue', heroClass: 'fighter' });
    const enemy = w.addHero({ id: 'e', team: 'red', heroClass: 'fighter' });
    const at = tileCenter(1, 18);
    put(killer, at.x + 300, at.y);
    put(near, at.x + 200, at.y - 150);
    const corner = tileCenter(28, 1);
    put(far, corner.x, corner.y);
    put(enemy, at.x + 100, at.y - 300);
    const m = spawnMinion(w, 'red', BOT_LANE, 'melee', at);
    m.minion!.path = [{ x: m.x, y: m.y }];
    m.stats = { ...m.stats, ad: 0 };
    m.hp = 1;
    expect(Math.hypot(far.x - m.x, far.y - m.y)).toBeGreaterThan(XP_SHARE_RADIUS);
    const goldBefore = killer.gold;
    const xpBefore = [killer.xp, near.xp, far.xp, enemy.xp];
    w.enqueueAttack('k', { targetId: m.id });
    const events = collect(w, 40);
    expect(w.npcs.has(m.id)).toBe(false);
    const gold = ofType(events, 'gold').filter((e) => e.data.reason === 'minion');
    expect(gold).toEqual([{ type: 'gold', data: { heroId: 'k', amount: MINION_GOLD.melee, reason: 'minion' }, onlyTo: 'k' }]);
    expect(killer.gold - goldBefore).toBeGreaterThanOrEqual(MINION_GOLD.melee);
    expect(killer.xp - xpBefore[0]!).toBeCloseTo((MINION_XP.melee * 1.25) / 2, 6);
    expect(near.xp - xpBefore[1]!).toBeCloseTo((MINION_XP.melee * 1.25) / 2, 6);
    expect(far.xp - xpBefore[2]!).toBe(0);
    expect(enemy.xp - xpBefore[3]!).toBe(0);
    const death = ofType(events, 'death').find((e) => e.data.unitId === m.id)!;
    expect(death.data).toMatchObject({ unitKind: 'minion', killerId: 'k' });
  });

  it('a minion killed by a tower gives no gold but still XP to nearby enemy heroes', () => {
    const w = towerWorld();
    const tower = w.npcs.get('red-bot-outer')!;
    const h = w.addHero({ id: 'r', team: 'red', heroClass: 'fighter' });
    put(h, tower.x + 100, tower.y - 100);
    const m = spawnMinion(w, 'blue', BOT_LANE, 'ranged', { x: tower.x - 300, y: tower.y });
    m.minion!.path = [{ x: m.x, y: m.y }];
    m.hp = 10;
    const events = collect(w, 40);
    expect(w.npcs.has(m.id)).toBe(false);
    expect(ofType(events, 'gold').filter((e) => e.data.reason === 'minion')).toHaveLength(0);
    expect(h.xp).toBeCloseTo(MINION_XP.ranged, 6);
  });
});
