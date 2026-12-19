/*
 * Scoreboard data (M5): kills / deaths / assists (damage or CC within ASSIST_WINDOW_MS), assist gold,
 * creep score (minions + jungle monsters last-hit).
 */
import { HERO_KILL_GOLD, MINION_GOLD, type JungleCampDef, type MapDef, type Stats } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { ofType, put, tough } from '../fixtures/skillKit';
import { TEST_MAP, tileCenter } from '../fixtures/testMap';
import { applyStatus } from '../skills/effects';
import { ASSIST_GOLD_SHARE, ASSIST_WINDOW_MS } from '../tuning';
import type { SimEvent } from '../types';
import { World } from '../World';
import { spawnMinion } from './minions';

const stats = (maxHp: number): Stats => ({
  maxHp, ad: 1, ap: 0, armor: 0, mr: 0, attackSpeed: 1, attackRange: 100, moveSpeed: 300, cdr: 0, lifesteal: 0,
});
const CAMPS: Record<string, JungleCampDef> = {
  wolf: {
    id: 'wolf', kind: 'normal', name: 'wolf', firstSpawnMs: 0, respawnMs: 60_000,
    monsters: [{ id: 'wolf', name: 'wolf', stats: stats(100), collisionRadius: 20, spriteSize: 32, basicAttack: { type: 'melee', windupMs: 100 }, xp: 10, gold: 10 }],
  },
};
const CAMP = tileCenter(8, 14);
const MAP: MapDef = { ...TEST_MAP, id: 'test-score', camps: [{ id: 'c1', campDefId: 'wolf', pos: CAMP }] };

function mk() {
  const w = new World({ map: MAP, seed: 9, campDefs: CAMPS });
  const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
  const a2 = w.addHero({ id: 'a2', team: 'blue', heroClass: 'fighter' });
  const a3 = w.addHero({ id: 'a3', team: 'blue', heroClass: 'fighter' });
  const r = w.addHero({ id: 'r', team: 'red', heroClass: 'fighter' });
  for (const h of [a, a2, a3]) tough(h);
  const events: SimEvent[] = [];
  const run = (n = 1) => {
    for (let i = 0; i < n; i++) {
      w.step();
      events.push(...w.drainEvents());
    }
  };
  const hit = (from: { id: string } | string, to: string, amount: number) =>
    w.queueDamage({ sourceId: typeof from === 'string' ? from : from.id, targetId: to, amount, damageType: 'true', isBasicAttack: false });
  return { w, a, a2, a3, r, events, run, hit };
}

describe('scoreboard – K/D/A', () => {
  it('kill, death, assists from damage and from crowd control; assist gold split evenly', () => {
    const { w, a, a2, a3, r, run, hit, events } = mk();
    run(1);
    hit(a2, 'r', 10); // damage assist
    applyStatus(w, r, 'stun', 300, { sourceId: 'a3', sourceTeam: 'blue' }); // CC assist
    run(1);
    const gold = { a: a.gold, a2: a2.gold, a3: a3.gold };
    hit(a, 'r', 1e6);
    run(1);
    expect(r.dead).toBe(true);
    expect([a.kills, r.deaths, a.assists, a2.assists, a3.assists]).toEqual([1, 1, 0, 1, 1]);
    const death = ofType(events, 'death').find((e) => e.data.unitId === 'r')!;
    expect(death.data.killerId).toBe('a');
    expect(death.data.assistIds.sort()).toEqual(['a2', 'a3']);
    const share = (HERO_KILL_GOLD * ASSIST_GOLD_SHARE) / 2;
    expect(a.gold - gold.a).toBe(HERO_KILL_GOLD);
    expect(a2.gold - gold.a2).toBe(Math.round(share));
    expect(a3.gold - gold.a3).toBe(Math.round(share));
  });

  it('no assist for damage / CC older than ASSIST_WINDOW_MS; a slow is CC (GD §4) and counts', () => {
    const { w, a, a2, a3, r, run, hit } = mk();
    hit(a2, 'r', 10);
    applyStatus(w, r, 'root', 300, { sourceId: 'a3', sourceTeam: 'blue' });
    run(1);
    run(ASSIST_WINDOW_MS / 50 + 2);
    applyStatus(w, r, 'slow', 1000, { sourceId: 'a3', sourceTeam: 'blue', power: 0.3 });
    hit(a, 'r', 1e6);
    run(1);
    expect([a.kills, a2.assists, a3.assists]).toEqual([1, 0, 1]);
  });
});

describe('scoreboard – creep score', () => {
  it('counts minions and monsters last-hit by the hero, not minions killed by others', () => {
    const { w, a, run, hit } = mk();
    const lane = MAP.lanes[0]!;
    const m1 = spawnMinion(w, 'red', lane, 'melee', tileCenter(10, 5));
    const m2 = spawnMinion(w, 'red', lane, 'ranged', tileCenter(12, 5));
    const ally = spawnMinion(w, 'blue', lane, 'melee', tileCenter(14, 5));
    put(a, tileCenter(11, 6).x, tileCenter(11, 6).y);
    const g = a.gold;
    hit(a, m1.id, 1e6);
    hit(ally, m2.id, 1e6); // minion last hit: no CS, no gold
    run(1);
    expect(a.cs).toBe(1);
    expect(a.gold - g).toBe(MINION_GOLD.melee);
    const wolf = [...w.npcs.values()].find((n) => n.monster)!;
    hit(a, wolf.id, 1e6);
    run(1);
    expect(a.cs).toBe(2);
  });
});
