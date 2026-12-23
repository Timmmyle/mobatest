/* Basic attacks slow enemy heroes, the nexus shoots back, multi kills are counted. */
import { BASIC_HIT_SLOW, MULTI_KILL_WINDOW_MS, NEXUS_STATS, TICK_MS, mitigate } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { ofType, put, tough } from '../fixtures/skillKit';
import { TEST_MAP, tileCenter } from '../fixtures/testMap';
import type { SimEvent, SimHero } from '../types';
import { World } from '../World';
import { killUnit } from './damage';
import { slowOf } from './stats';

function mk(structures = false) {
  const w = new World({ map: TEST_MAP, seed: 3, campDefs: {}, structures, minions: false });
  const events: SimEvent[] = [];
  const run = (n: number, each?: () => void): void => {
    for (let i = 0; i < n; i++) {
      w.step();
      events.push(...w.drainEvents());
      each?.();
    }
  };
  const hero = (id: string, team: 'blue' | 'red', x: number, y: number): SimHero => {
    const h = w.addHero({ id, team, heroClass: 'fighter' });
    tough(h);
    put(h, x, y);
    return h;
  };
  return { w, events, run, hero };
}
const C = tileCenter(15, 10);

describe('basic attack slow', () => {
  it('slows the enemy hero by 45 % for half a second, two attackers do not add up', () => {
    const { w, run, hero } = mk();
    const b = hero('b', 'red', C.x, C.y);
    hero('a1', 'blue', C.x - 60, C.y);
    hero('a2', 'blue', C.x + 60, C.y);
    const full = b.stats.moveSpeed;
    w.enqueueAttack('a1', { targetId: 'b' });
    w.enqueueAttack('a2', { targetId: 'b' });
    let slowed = 0;
    let min = full;
    let maxSlow = 0;
    run(60, () => {
      if (slowOf(b) > 0) slowed++;
      maxSlow = Math.max(maxSlow, slowOf(b));
      min = Math.min(min, b.stats.moveSpeed);
    });
    expect(maxSlow).toBeCloseTo(BASIC_HIT_SLOW, 6);
    expect(min).toBeCloseTo(full * (1 - BASIC_HIT_SLOW), 3);
    expect(slowed).toBeGreaterThan(8);
  });

  it('wears off after half a second', () => {
    const { w, events, run, hero } = mk();
    const b = hero('b', 'red', C.x, C.y);
    hero('a', 'blue', C.x - 60, C.y);
    w.enqueueAttack('a', { targetId: 'b' });
    for (let i = 0; i < 60 && !ofType(events, 'damage').length; i++) run(1);
    expect(slowOf(b)).toBeCloseTo(BASIC_HIT_SLOW, 6);
    w.enqueueAttack('a', { targetId: null } as never);
    put(w.heroes.get('a')!, 3 * 48, 2 * 48);
    run(Math.ceil(500 / TICK_MS) + 2);
    expect(slowOf(b)).toBe(0);
  });
});

describe('nexus', () => {
  it('shoots an enemy hero in range', () => {
    const { w, events, run, hero } = mk(true);
    const p = TEST_MAP.bases.red.nexus;
    const a = hero('a', 'blue', p.x - 300, p.y + 100);
    run(40);
    const hits = ofType(events, 'damage').filter((e) => e.data.sourceId === 'red-nexus' && e.data.targetId === 'a');
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]!.data.amount).toBeCloseTo(mitigate(NEXUS_STATS.damage, a.stats.armor), 6);
    expect(w.npcs.get('red-nexus')!.targetId).toBe('a');
  });
});

describe('multi kill', () => {
  it('counts kills inside the window, first blood once', () => {
    const { w, events, run, hero } = mk();
    hero('a', 'blue', C.x, C.y);
    const v = ['r1', 'r2', 'r3'].map((id, i) => hero(id, 'red', C.x + 100 * (i + 1), C.y));
    killUnit(w, v[0]!, 'a');
    run(20);
    killUnit(w, v[1]!, 'a');
    run(Math.ceil(MULTI_KILL_WINDOW_MS / TICK_MS) + 2);
    killUnit(w, v[2]!, 'a');
    run(1);
    const d = ofType(events, 'death').map((e) => e.data);
    expect(d.map((x) => x.multiKill)).toEqual([1, 2, 1]);
    expect(d.map((x) => !!x.firstBlood)).toEqual([true, false, false]);
  });
});
