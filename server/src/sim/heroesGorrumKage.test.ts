/*
 * Scenario tests for Gorrum (tank) and Kage (assassin) with the real registry (shared/src/heroes).
 * Numbers are read from the HeroDefs where practical so content can rebalance.
 */
import { describe, expect, it } from 'vitest';
import { CLASS_BASE_STATS, HEROES, TOWER_STATS, circleHitsWall, type MapDef } from '@rift/shared';
import { ROW_Y, damageTo, harness, ofType, put, tough, type Harness } from './fixtures/skillKit';
import { TEST_MAP, tileCenter } from './fixtures/testMap';
import { hasStatus } from './units';
import type { SimEvent, SimUnit } from './types';
import { World } from './World';

const gorrum = HEROES['gorrum']!;
const kage = HEROES['kage']!;

/** Steps until `pred` holds (max n ticks). Returns the number of ticks taken, or -1. */
function until(h: Harness, pred: () => boolean, n = 400): number {
  for (let i = 0; i < n; i++) {
    if (pred()) return i;
    h.run(1);
  }
  return pred() ? n : -1;
}

/** Measured duration (ms) of status `type` on `u`, starting from its first appearance. */
function statusDuration(h: Harness, u: SimUnit, type: Parameters<typeof hasStatus>[1]): number {
  expect(until(h, () => hasStatus(u, type), 60)).toBeGreaterThanOrEqual(0);
  const t0 = h.w.timeMs;
  expect(until(h, () => !hasStatus(u, type), 200)).toBeGreaterThan(0);
  return h.w.timeMs - t0;
}

const shieldOf = (u: SimUnit, key: string) => u.shields.find((s) => s.key === key);

describe('Gorrum', () => {
  it('is sturdier than the plain tank base (statOverrides / growthOverrides)', () => {
    const h = harness(gorrum, undefined, { fragile: true });
    expect(h.a.stats.maxHp).toBe(CLASS_BASE_STATS.tank.base.maxHp + 120);
    expect(h.a.stats.armor).toBe(CLASS_BASE_STATS.tank.base.armor + 8);
    expect(h.a.stats.mr).toBe(CLASS_BASE_STATS.tank.base.mr + 6);
  });

  it('passive – standing still 2 s gives a shield of 10% max HP (3 s); shared internal cooldown 8 s', () => {
    const h = harness(gorrum);
    put(h.b, 1400); // out of the way
    h.run(30); // 1.5 s
    expect(shieldOf(h.a, 'gorrum_p')).toBeUndefined();
    expect(until(h, () => !!shieldOf(h.a, 'gorrum_p'), 20)).toBeGreaterThan(0); // at 2 s (hook checks every 500 ms)
    expect(h.w.timeMs).toBeLessThanOrEqual(2100);
    const s = shieldOf(h.a, 'gorrum_p');
    expect(s).toBeDefined();
    expect(s!.amount).toBeCloseTo(0.1 * h.a.stats.maxHp);
    const firstAt = h.w.timeMs;
    // shield lasts 3 s, cooldown 8 s: none until 8 s after, then back
    expect(until(h, () => !shieldOf(h.a, 'gorrum_p'), 200)).toBeGreaterThan(0);
    expect(h.w.timeMs - firstAt).toBeGreaterThanOrEqual(2800);
    expect(until(h, () => !!shieldOf(h.a, 'gorrum_p'), 300)).toBeGreaterThan(0);
    expect(h.w.timeMs - firstAt).toBeGreaterThanOrEqual(8000);
    expect(h.w.timeMs - firstAt).toBeLessThanOrEqual(8600);
  });

  it('passive – no shield while moving', () => {
    const h = harness(gorrum);
    put(h.b, 1400);
    for (let i = 1; i <= 80; i++) {
      const dir = Math.floor(i / 10) % 2 === 0 ? 1 : -1;
      h.w.enqueueInput('a', { seq: i, move: { x: dir, y: 0 }, aim: { x: 0, y: 0 } });
      h.run(1);
    }
    expect(shieldOf(h.a, 'gorrum_p')).toBeUndefined();
  });

  it('passive – damaged by an enemy hero gives a 10% shield, once per 8 s (shared with the standing-still trigger)', () => {
    const h = harness(gorrum, { ...gorrum, id: 'gorrum_b' });
    h.b.skillRanks = [1, 1, 1];
    h.a.lastMovedAt = 1e9; // not "standing still"
    h.cast(h.b, 1, { x: 400, y: ROW_Y }); // rock from b
    h.run(10);
    expect(damageTo(h.events, 'a')).toBeGreaterThan(0);
    expect(shieldOf(h.a, 'gorrum_p')).toBeDefined();
    // ~6.5 s later (passive still cooling down): a hit gives no new shield
    h.run(120);
    h.b.cooldownEnds[0] = 0;
    h.a.shields = h.a.shields.filter((s) => s.key !== 'gorrum_p');
    h.cast(h.b, 1, { x: 400, y: ROW_Y });
    h.run(10);
    expect(shieldOf(h.a, 'gorrum_p')).toBeUndefined();
    // after the 8 s cooldown the next hit shields again
    h.run(40);
    h.b.cooldownEnds[0] = 0;
    h.cast(h.b, 1, { x: 400, y: ROW_Y });
    h.run(10);
    expect(shieldOf(h.a, 'gorrum_p')).toBeDefined();
  });

  it('1 – big rock (radius 65) stuns 0.75 s, hits targets 80 px off the line (a tank target: −15%)', () => {
    const h = harness(gorrum);
    h.cast(h.a, 1, { x: 700, y: ROW_Y });
    expect(statusDuration(h, h.b, 'stun')).toBeCloseTo(750, -2);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);

    const off = harness(gorrum);
    put(off.b, 700, ROW_Y + 80);
    off.cast(off.a, 1, { x: 700, y: ROW_Y });
    off.run(20);
    expect(damageTo(off.events, 'b')).toBeGreaterThan(0);

    const t = harness(gorrum, { ...gorrum, id: 'gorrum_b' });
    t.cast(t.a, 1, { x: 700, y: ROW_Y });
    const d = statusDuration(t, t.b, 'stun');
    expect(d).toBeGreaterThanOrEqual(600);
    expect(d).toBeLessThanOrEqual(700); // 750 × 0.85 = 637.5
  });

  it('2 – shield (base + 10% max HP), +15% move speed for 2 s, NO self slow; enemies within 300 px slowed 30%', () => {
    const h = harness(gorrum);
    put(h.b, 600); // 200 px
    h.a.lastMovedAt = 1e9; // keep the passive out of the way
    h.run(1);
    const speed = h.a.stats.moveSpeed;
    const enemySpeed = h.b.stats.moveSpeed;
    h.cast(h.a, 2, { x: 700, y: ROW_Y });
    h.run(1);
    const s = shieldOf(h.a, 'gorrum_2');
    expect(s!.amount).toBeCloseTo(120 + 0.1 * h.a.stats.maxHp);
    expect(hasStatus(h.a, 'slow')).toBe(false);
    expect(h.a.stats.moveSpeed).toBeCloseTo(speed * 1.15);
    expect(h.b.stats.moveSpeed).toBeCloseTo(enemySpeed * 0.7);
    const d = statusDuration(h, h.b, 'slow');
    expect(d).toBeGreaterThanOrEqual(1650);
    expect(d).toBeLessThanOrEqual(1800);

    const far = harness(gorrum);
    put(far.b, 400 + 300 + far.b.radius + 40);
    far.cast(far.a, 2, { x: 700, y: ROW_Y });
    far.run(5);
    expect(hasStatus(far.b, 'slow')).toBe(false);
  });

  it('3 – quake stuns every enemy within 375 px for 1.25 s, not beyond', () => {
    const h = harness(gorrum);
    put(h.b, 750); // 350 px
    h.cast(h.a, 3, { x: 400, y: ROW_Y });
    expect(statusDuration(h, h.b, 'stun')).toBeCloseTo(1250, -2);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);

    const far = harness(gorrum);
    put(far.b, 400 + 375 + far.b.radius + 40);
    far.cast(far.a, 3, { x: 400, y: ROW_Y });
    far.run(10);
    expect(hasStatus(far.b, 'stun')).toBe(false);
    expect(damageTo(far.events, 'b')).toBe(0);
  });
});

describe('Kage', () => {
  function basicHits(h: Harness, ticks: number): number[] {
    const before = h.events.length;
    h.run(ticks);
    return ofType(h.events.slice(before), 'damage')
      .filter((e) => e.data.sourceId === 'a' && e.data.targetId === 'b')
      .map((e) => e.data.amount);
  }

  it('passive – +20% damage only when hitting from behind the target (target facing)', () => {
    const h = harness(kage);
    h.b.stats = { ...h.b.stats, armor: 0 };
    put(h.b, 450);
    h.b.facing = 0; // faces +x, Kage (x=400) is behind
    h.w.enqueueAttack('a', { targetId: 'b' });
    const behind = basicHits(h, 30)[0]!;
    h.w.enqueueStopAttack('a');
    h.run(30);
    h.b.facing = Math.PI; // faces Kage
    h.w.enqueueAttack('a', { targetId: 'b' });
    const front = basicHits(h, 30)[0]!;
    expect(behind).toBeCloseTo(front * 1.2);
    expect(front).toBeCloseTo(h.a.stats.ad);
  });

  it('2 – stealth 2 s + 15% move speed; enemies cannot lock it and drop an existing lock', () => {
    const h = harness(kage);
    put(h.b, 470);
    h.a.lastCombatAt = 1e9; // in combat: no assassin out-of-combat speed bonus
    h.run(1);
    const speed = h.a.stats.moveSpeed;
    h.w.enqueueAttack('b', { targetId: 'a' });
    h.run(2);
    expect(h.b.attackTargetId).toBe('a');
    h.cast(h.a, 2, { x: 400, y: ROW_Y });
    expect(hasStatus(h.a, 'stealth')).toBe(true);
    h.run(1);
    expect(h.a.stats.moveSpeed).toBeCloseTo(speed * 1.15);
    expect(h.b.attackTargetId).toBe('');
    h.w.enqueueAttack('b', { targetId: 'a' });
    h.w.enqueueAttack('b', { point: { x: h.a.x, y: h.a.y } });
    h.run(2);
    expect(h.b.attackTargetId).toBe('');
    const dur = statusDuration(h, h.a, 'stealth');
    expect(dur).toBeGreaterThanOrEqual(1850);
    expect(dur).toBeLessThanOrEqual(2050);
  });

  it('2 – unit-targeted skills cannot pick a stealthed Kage; area skills and projectiles still hit', () => {
    const h = harness(kage, gorrum);
    h.b.skillRanks = [1, 1, 1];
    put(h.b, 600);
    h.cast(h.a, 2, { x: 400, y: ROW_Y });
    // enemy Kage (unit-targeted ult) cannot select it
    const k = harness(kage, { ...kage, id: 'kage_b' });
    k.b.skillRanks = [1, 1, 1];
    put(k.b, 600);
    k.cast(k.a, 2, { x: 400, y: ROW_Y });
    const ev = k.cast(k.b, 3, { x: k.a.x, y: k.a.y }, 'a');
    expect(ofType(ev, 'castFailed').map((e) => e.data.reason)).toEqual(['noTarget']);
    expect(k.b.cooldownEnds[2]).toBe(0);
    expect(damageTo(k.events, 'a')).toBe(0);
    // Gorrum's rock (projectile) and quake (circle) still hit
    h.cast(h.b, 1, { x: 400, y: ROW_Y });
    h.run(10);
    expect(damageTo(h.events, 'a')).toBeGreaterThan(0);
    expect(hasStatus(h.a, 'stun')).toBe(true);
    const afterRock = damageTo(h.events, 'a');
    h.cast(h.b, 3, { x: 600, y: ROW_Y });
    h.run(10);
    expect(damageTo(h.events, 'a')).toBeGreaterThan(afterRock);
  });

  it('2 – stealth breaks on basic attack and on casting', () => {
    const h = harness(kage);
    put(h.b, 450);
    h.cast(h.a, 2, { x: 400, y: ROW_Y });
    expect(hasStatus(h.a, 'stealth')).toBe(true);
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.run(20);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    expect(hasStatus(h.a, 'stealth')).toBe(false);

    const c = harness(kage);
    put(c.b, 1400);
    c.cast(c.a, 2, { x: 400, y: ROW_Y });
    expect(hasStatus(c.a, 'stealth')).toBe(true);
    c.cast(c.a, 1, { x: 900, y: ROW_Y });
    expect(hasStatus(c.a, 'stealth')).toBe(false);
  });

  it('3 – blinks behind the target (its facing), out of walls; range 600; ×2 under 30% HP', () => {
    const h = harness(kage);
    h.b.stats = { ...h.b.stats, armor: 0 };
    put(h.b, 800);
    h.b.facing = Math.PI; // faces Kage → behind = x > 800
    const ev = h.cast(h.a, 3, { x: 800, y: ROW_Y }, 'b');
    expect(ofType(ev, 'castFailed')).toHaveLength(0);
    h.run(2);
    expect(h.a.x).toBeGreaterThan(800);
    expect(Math.abs(h.a.y - ROW_Y)).toBeLessThan(2);
    const high = damageTo(h.events, 'b');
    const ad = h.a.stats.ad;
    expect(high).toBeCloseTo((160 + 1.1 * ad) * 1.2); // lands behind: passive applies

    const low = harness(kage);
    low.b.stats = { ...low.b.stats, armor: 0 };
    put(low.b, 800);
    low.b.facing = Math.PI;
    low.b.hp = 0.2 * low.b.stats.maxHp;
    low.cast(low.a, 3, { x: 800, y: ROW_Y }, 'b');
    low.run(2);
    expect(damageTo(low.events, 'b')).toBeCloseTo(high * 2);

    // out of range
    const far = harness(kage);
    put(far.b, 400 + 600 + far.a.radius + far.b.radius + 30);
    far.cast(far.a, 3, { x: far.b.x, y: ROW_Y }, 'b');
    far.run(2);
    expect(damageTo(far.events, 'b')).toBe(0);
    expect(far.a.x).toBe(400);

    // target backed against the top wall, facing down: Kage lands on a free spot
    const wall = harness(kage);
    const spot = tileCenter(10, 1);
    put(wall.b, spot.x, spot.y);
    wall.b.facing = Math.PI / 2;
    put(wall.a, spot.x, spot.y + 300);
    wall.cast(wall.a, 3, spot, 'b');
    wall.run(2);
    expect(circleHitsWall(wall.w.grid, wall.a.x, wall.a.y, wall.a.radius)).toBe(false);
    expect(damageTo(wall.events, 'b')).toBeGreaterThan(0);
  });
});

describe('Kage stealth vs towers and bots', () => {
  const MAP: MapDef = {
    ...TEST_MAP,
    id: 'test-kage-tower',
    towers: [{ id: 'red-bot-outer', team: 'red', lane: 'bot', tier: 'outer', pos: tileCenter(20, 15) }],
  };

  it('a tower drops a stealthed Kage and stops shooting it', () => {
    const w = new World({ map: MAP, seed: 3, heroDefs: { kage }, campDefs: {} });
    const a = w.addHero({ id: 'a', team: 'blue', heroId: 'kage' });
    a.skillRanks = [1, 1, 1];
    tough(a);
    const t = tileCenter(20, 15);
    put(a, t.x - 300, t.y);
    const events: SimEvent[] = [];
    const run = (n: number) => {
      for (let i = 0; i < n; i++) {
        w.step();
        events.push(...w.drainEvents());
      }
    };
    run(30);
    const tower = w.npcs.get('red-bot-outer')!;
    expect(tower.targetId).toBe('a');
    expect(TOWER_STATS.outer.range).toBeGreaterThan(200);
    w.enqueueCast('a', { slot: 2, point: { x: a.x, y: a.y } });
    run(2);
    expect(hasStatus(a, 'stealth')).toBe(true);
    expect(tower.targetId).toBe('');
    const shotsBefore = ofType(events, 'damage').filter((e) => e.data.targetId === 'a').length;
    run(30); // 1.5 s, still stealthed (allow one shot already in flight)
    const shotsAfter = ofType(events, 'damage').filter((e) => e.data.targetId === 'a').length;
    expect(shotsAfter - shotsBefore).toBeLessThanOrEqual(1);
  });

  it('an enemy bot does not lock a stealthed Kage', () => {
    const h = harness(kage, gorrum);
    tough(h.b);
    put(h.b, 600);
    h.b.skillRanks = [1, 1, 1];
    h.w.addBot('b');
    h.cast(h.a, 2, { x: 400, y: ROW_Y });
    for (let i = 0; i < 35; i++) {
      h.run(1);
      if (!hasStatus(h.a, 'stealth')) break;
      expect(h.b.attackTargetId).not.toBe('a');
    }
  });
});
