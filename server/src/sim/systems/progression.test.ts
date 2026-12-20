import { HERO_KILL_GOLD, MAX_LEVEL, PASSIVE_GOLD_PER_SEC, START_GOLD, XP_TABLE, heroKillXp, heroStatsAtLevel } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { ofType, put } from '../fixtures/skillKit';
import { TEST_MAP } from '../fixtures/testMap';
import type { SimEvent } from '../types';
import { World } from '../World';
import { grantXp, shareXpNear } from './progression';

function mk() {
  const w = new World({ map: TEST_MAP, seed: 1 });
  const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
  const b = w.addHero({ id: 'b', team: 'red', heroClass: 'fighter' });
  const events: SimEvent[] = [];
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      w.step();
      events.push(...w.drainEvents());
    }
  };
  return { w, a, b, events, run };
}

describe('progression – XP and levels', () => {
  it('level 1 has 1 skill point; XP_TABLE thresholds level up, +1 point and stats per level', () => {
    const { w, a } = mk();
    expect(a.level).toBe(1);
    expect(a.skillPoints).toBe(1);
    expect(a.xp).toBe(0);
    grantXp(w, a, XP_TABLE[1]! - 1);
    expect(a.level).toBe(1);
    grantXp(w, a, 1);
    expect(a.level).toBe(2);
    expect(a.skillPoints).toBe(2);
    expect(a.baseStats.maxHp).toBe(heroStatsAtLevel('fighter', 2).maxHp);
    expect(ofType(w.drainEvents(), 'levelUp').map((e) => e.data.level)).toEqual([2]);
    // multi-level jump keeps XP and emits one event per level
    grantXp(w, a, XP_TABLE[4]! - a.xp);
    expect(a.level).toBe(5);
    expect(a.xp).toBe(XP_TABLE[4]);
    expect(ofType(w.drainEvents(), 'levelUp').map((e) => e.data.level)).toEqual([3, 4, 5]);
    grantXp(w, a, 1e6);
    expect(a.level).toBe(MAX_LEVEL);
    expect(a.skillPoints).toBe(MAX_LEVEL);
  });

  it('missing HP is kept on level-up', () => {
    const { w, a, run } = mk();
    put(a, 700, 400); // away from the fountain
    run(1);
    a.hp = a.stats.maxHp - 100;
    grantXp(w, a, XP_TABLE[1]!);
    run(1);
    // one tick of Stats.hpRegen (HP/s) at the new level
    expect(a.stats.maxHp - a.hp).toBeCloseTo(100 - ((a.stats.hpRegen ?? 0) * 50) / 1000, 6);
  });

  it('hero kill: killer gets 150 + 40 × level gap XP and 300 gold', () => {
    const { w, a, b, run, events } = mk();
    w.setLevel(b, 3);
    run(1);
    b.hp = 1;
    w.queueDamage({ sourceId: 'a', targetId: 'b', amount: 1e6, damageType: 'true', isBasicAttack: false });
    run(1);
    expect(b.dead).toBe(true);
    expect(a.xp).toBe(heroKillXp(3, 1));
    expect(a.xp).toBe(230);
    const gold = ofType(events, 'gold').filter((e) => e.data.reason === 'hero');
    expect(gold).toHaveLength(1);
    expect(gold[0]!).toMatchObject({ onlyTo: 'a', data: { heroId: 'a', amount: HERO_KILL_GOLD } });
  });

  it('minion XP is shared among allied heroes within XP_SHARE_RADIUS', () => {
    const { w, a } = mk();
    const a2 = w.addHero({ id: 'a2', team: 'blue', heroClass: 'fighter' });
    const a3 = w.addHero({ id: 'a3', team: 'blue', heroClass: 'fighter' });
    put(a, 300, 300);
    put(a2, 400, 300);
    put(a3, 300 + 2000, 300);
    shareXpNear(w, 'blue', { ...a, x: 350, y: 300 }, 60);
    expect(a.xp).toBe(37.5);
    expect(a2.xp).toBe(37.5);
    expect(a3.xp).toBe(0);
  });
});

describe('progression – gold', () => {
  it('starts with START_GOLD and earns PASSIVE_GOLD_PER_SEC each second', () => {
    const { a, run } = mk();
    expect(a.gold).toBe(START_GOLD);
    run(200); // 10 s
    expect(a.gold).toBe(START_GOLD + 10 * PASSIVE_GOLD_PER_SEC);
  });
});
