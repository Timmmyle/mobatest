/*
 * Rift Herald (M5): boss reward for the killing team, lane choice, structure-first AI, towers treat it
 * like a minion, despawn after its duration.
 */
import { HERALD_DURATION_MS, JUNGLE_CAMPS, RIFT_MAP, type JungleCampDef, type MapDef, type Stats } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { ofType, put, tough } from '../fixtures/skillKit';
import { TEST_MAP, tileCenter } from '../fixtures/testMap';
import type { SimEvent, SimNpc } from '../types';
import { World } from '../World';
import { heraldLane, spawnHerald } from './minions';

const reward = JUNGLE_CAMPS.boss!.reward!;
if (reward.type !== 'herald') throw new Error('boss reward is not a herald');
const HERALD_STATS: Stats = reward.heraldStats;

const BOSS: JungleCampDef = {
  id: 'boss', kind: 'boss', name: 'boss', firstSpawnMs: 0, respawnMs: 240_000, reward,
  monsters: [{
    id: 'rift', name: 'rift', collisionRadius: 30, spriteSize: 64, basicAttack: { type: 'melee', windupMs: 100 }, xp: 0, gold: 0,
    stats: { maxHp: 100, ad: 1, ap: 0, armor: 0, mr: 0, attackSpeed: 1, attackRange: 100, moveSpeed: 300, cdr: 0, lifesteal: 0 },
  }],
};

/** Red: two towers on the bottom lane, one on the top lane. */
const MAP: MapDef = {
  ...TEST_MAP,
  id: 'test-herald',
  towers: [
    { id: 'red-bot-outer', team: 'red', lane: 'bot', tier: 'outer', pos: tileCenter(18, 16) },
    { id: 'red-bot-inner', team: 'red', lane: 'bot', tier: 'inner', pos: tileCenter(26, 10) },
    { id: 'red-top-outer', team: 'red', lane: 'top', tier: 'outer', pos: tileCenter(12, 3) },
  ],
  camps: [{ id: 'pit', campDefId: 'boss', pos: tileCenter(8, 12) }],
};

function mk() {
  const w = new World({ map: MAP, seed: 6, campDefs: { boss: BOSS }, minions: false });
  const events: SimEvent[] = [];
  const run = (n = 1) => {
    for (let i = 0; i < n; i++) {
      w.step();
      events.push(...w.drainEvents());
    }
  };
  const heralds = () => [...w.npcs.values()].filter((n) => n.kind === 'herald') as SimNpc[];
  return { w, events, run, heralds };
}

describe('rift herald', () => {
  it('killing the boss gives the killing team a herald on the lane with the fewest enemy towers', () => {
    const { w, run, heralds, events } = mk();
    const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
    run(1);
    const boss = [...w.npcs.values()].find((n) => n.kind === 'boss')!;
    w.queueDamage({ sourceId: a.id, targetId: boss.id, amount: 1e6, damageType: 'true', isBasicAttack: false });
    run(1);
    const [h] = heralds();
    expect(h).toBeDefined();
    expect(h!.team).toBe('blue');
    expect(h!.defId).toBe('herald');
    expect(h!.minion?.lane).toBe('top'); // red has 1 tower on top, 2 on bot
    expect(h!.stats.maxHp).toBe(HERALD_STATS.maxHp);
    expect(h!.herald?.expiresAt).toBe(50 + HERALD_DURATION_MS);
    const spawn = MAP.bases.blue.minionSpawn.top;
    expect(Math.hypot(h!.x - spawn.x, h!.y - spawn.y)).toBeLessThan(60);
    expect(ofType(events, 'announce').some((e) => e.data.kind === 'heraldSpawned' && e.data.team === 'blue')).toBe(true);
  });

  it('lane ties are broken by the seeded match RNG (same seed → same lane)', () => {
    const map: MapDef = { ...MAP, towers: [] };
    const pick = (seed: number) => heraldLane(new World({ map, seed, campDefs: {}, minions: false }), 'blue')!.id;
    expect(pick(1)).toBe(pick(1));
    const seen = new Set<string>();
    for (let s = 1; s <= 12; s++) seen.add(pick(s));
    expect(seen).toEqual(new Set(['top', 'bot']));
  });

  it('rift map (3 lanes): ties pick any of top / mid / bot; the lane with the fewest enemy towers wins', () => {
    const pick = (seed: number) => heraldLane(new World({ map: RIFT_MAP, seed, campDefs: {}, minions: false }), 'blue')!.id;
    const seen = new Set<string>();
    for (let s = 1; s <= 30; s++) seen.add(pick(s));
    expect(seen).toEqual(new Set(['top', 'mid', 'bot']));
    // red loses its mid outer tower → the blue herald goes mid, from the blue mid minion spawn
    const w = new World({ map: RIFT_MAP, seed: 3, campDefs: {}, minions: false });
    w.npcs.delete('red-mid-outer');
    const h = spawnHerald(w, 'blue', HERALD_STATS, HERALD_DURATION_MS)!;
    expect(h.minion!.lane).toBe('mid');
    const spawn = RIFT_MAP.bases.blue.minionSpawn.mid;
    expect(Math.hypot(h.x - spawn.x, h.y - spawn.y)).toBeLessThan(80);
  });

  it('pushes: attacks the tower first (not the hero next to it); the tower shoots the herald, not the hero', () => {
    const { w, run, events } = mk();
    const tower = w.npcs.get('red-bot-outer')!;
    const bot = MAP.lanes.find((l) => l.id === 'bot')!;
    const h = spawnHerald(w, 'blue', HERALD_STATS, HERALD_DURATION_MS, bot)!;
    put(h, tower.x - 350, tower.y);
    const foe = w.addHero({ id: 'r', team: 'red', heroClass: 'fighter' });
    tough(foe);
    put(foe, tower.x - 200, tower.y - 60);
    const ally = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
    tough(ally);
    put(ally, tower.x - 300, tower.y + 60); // in tower range, never attacks
    run(20);
    expect(h.targetId).toBe(tower.id);
    for (let i = 0; i < 60 * 20 && !tower.dead; i++) run(1);
    expect(tower.dead).toBe(true);
    const shots = ofType(events, 'damage').filter((e) => e.data.sourceId === tower.id);
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((e) => e.data.targetId === h.id)).toBe(true);
    expect(ofType(events, 'damage').some((e) => e.data.sourceId === h.id && e.data.targetId === 'r')).toBe(false);
  });

  it('vanishes after its duration (no death event, no reward)', () => {
    const { w, run, heralds, events } = mk();
    const top = MAP.lanes.find((l) => l.id === 'top')!;
    const h = spawnHerald(w, 'blue', HERALD_STATS, 2000, top)!;
    run(39);
    expect(heralds()).toHaveLength(1);
    run(2);
    expect(heralds()).toHaveLength(0);
    expect(ofType(events, 'death').some((e) => e.data.unitId === h.id)).toBe(false);
  });
});
