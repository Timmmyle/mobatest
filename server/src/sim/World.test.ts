import { describe, expect, it } from 'vitest';
import { CLASS_BASE_STATS, RIFT_MAP, TEAM_SIZE, TILE, circleHitsWall, type InputMsg } from '@rift/shared';
import { TEST_MAP, tileCenter } from './fixtures/testMap';
import { INPUT_BUDGET_CAP_MS, MAX_INPUT_QUEUE } from './systems/input';
import { World } from './World';
import { Rng } from './rng';

const SPEED = CLASS_BASE_STATS.fighter.base.moveSpeed; // default hero stats
const STEP = (SPEED * 50) / 1000;

function makeWorld() {
  return new World({ map: TEST_MAP, seed: 42 });
}

function input(seq: number, mx: number, my: number, aim = { x: 0, y: 0 }): InputMsg {
  return { seq, move: { x: mx, y: my }, aim };
}

describe('World – spawn', () => {
  it('spawns heroes at their team spawn points, a full team each, outside walls', () => {
    const w = makeWorld();
    const ids = Array.from({ length: TEAM_SIZE * 2 }, (_, i) => `h${i}`);
    ids.forEach((id, i) => w.addHero({ id, team: i % 2 === 0 ? 'blue' : 'red' }));
    const blue = [...w.heroes.values()].filter((h) => h.team === 'blue');
    expect(blue.map((h) => ({ x: h.x, y: h.y }))).toEqual(TEST_MAP.bases.blue.heroSpawns);
    const red = [...w.heroes.values()].filter((h) => h.team === 'red');
    expect(red.map((h) => ({ x: h.x, y: h.y }))).toEqual(TEST_MAP.bases.red.heroSpawns);
    for (const h of w.heroes.values()) expect(circleHitsWall(w.grid, h.x, h.y, h.radius)).toBe(false);
  });

  it('reuses a freed spawn slot', () => {
    const w = makeWorld();
    w.addHero({ id: 'a', team: 'blue' });
    w.addHero({ id: 'b', team: 'blue' });
    w.removeHero('a');
    const c = w.addHero({ id: 'c', team: 'blue' });
    expect(c.spawnIndex).toBe(0);
  });

  it('spawns on the real rift map without overlapping walls', () => {
    const w = new World({ map: RIFT_MAP, seed: 1 });
    for (let i = 0; i < 6; i++) w.addHero({ id: `h${i}`, team: i < 3 ? 'blue' : 'red' });
    for (const h of w.heroes.values()) expect(circleHitsWall(w.grid, h.x, h.y, h.radius)).toBe(false);
  });
});

describe('World – input + movement', () => {
  it('moves one step per input at hero move speed and acks the seq', () => {
    const w = makeWorld();
    const h = w.addHero({ id: 'a', team: 'blue' });
    h.x = tileCenter(8, 14).x;
    h.y = tileCenter(8, 14).y;
    const x0 = h.x;
    for (let i = 1; i <= 4; i++) {
      w.enqueueInput('a', input(i, 1, 0));
      w.step();
    }
    expect(h.x - x0).toBeCloseTo(STEP * 4, 6);
    expect(h.lastInputSeq).toBe(4);
    expect(w.timeMs).toBe(200);
    expect(w.tick).toBe(4);
  });

  it('normalizes the move vector (no speed hack by sending a long vector)', () => {
    const w = makeWorld();
    const h = w.addHero({ id: 'a', team: 'blue' });
    h.x = tileCenter(8, 14).x;
    h.y = tileCenter(8, 14).y;
    const x0 = h.x;
    w.enqueueInput('a', input(1, 50, 0));
    w.step();
    expect(h.x - x0).toBeCloseTo(STEP, 6);
  });

  it('drops stale / duplicate / malformed seqs', () => {
    const w = makeWorld();
    w.addHero({ id: 'a', team: 'blue' });
    expect(w.enqueueInput('a', input(5, 1, 0))).toBe('ok');
    expect(w.enqueueInput('a', input(5, 1, 0))).toBe('stale');
    expect(w.enqueueInput('a', input(3, 1, 0))).toBe('stale');
    expect(w.enqueueInput('a', { seq: 1.5, move: { x: 1, y: 0 } })).toBe('invalid');
    expect(w.enqueueInput('a', { seq: -1 })).toBe('invalid');
    expect(w.enqueueInput('a', null)).toBe('invalid');
    expect(w.enqueueInput('a', 'x')).toBe('invalid');
    expect(w.enqueueInput('zzz', input(9, 1, 0))).toBe('unknownHero');
    expect(w.enqueueInput('a', { seq: 6, move: { x: 'a', y: 0 }, aim: { x: Infinity, y: 0 } })).toBe('ok');
  });

  it('limits speed when a client floods inputs (budget cap)', () => {
    const w = makeWorld();
    const h = w.addHero({ id: 'a', team: 'blue' });
    h.x = tileCenter(2, 12).x;
    h.y = tileCenter(2, 12).y;
    const x0 = h.x;
    // 10 ticks, but the client sends 5 inputs per tick
    let seq = 0;
    for (let t = 0; t < 10; t++) {
      for (let k = 0; k < 5; k++) w.enqueueInput('a', input(++seq, 1, 0));
      w.step();
    }
    // at most 1 step per tick on average (+ never more than the budget cap at once)
    expect(h.x - x0).toBeLessThanOrEqual(STEP * 10 + 1e-6);
    expect(h.inputQueue.length).toBeLessThanOrEqual(MAX_INPUT_QUEUE);
  });

  it('catches up after jitter (2 inputs arrive in one tick) without exceeding the cap', () => {
    const w = makeWorld();
    const h = w.addHero({ id: 'a', team: 'blue' });
    h.x = tileCenter(2, 12).x;
    h.y = tileCenter(2, 12).y;
    const x0 = h.x;
    w.step(); // starved tick
    w.enqueueInput('a', input(1, 1, 0));
    w.enqueueInput('a', input(2, 1, 0));
    w.step();
    expect(h.x - x0).toBeCloseTo(STEP * 2, 6);
    expect(h.lastInputSeq).toBe(2);
    // long starvation: burst bounded by INPUT_BUDGET_CAP_MS
    for (let i = 0; i < 20; i++) w.step();
    for (let s = 3; s < 13; s++) w.enqueueInput('a', input(s, 1, 0));
    const x1 = h.x;
    w.step();
    expect(h.x - x1).toBeCloseTo(STEP * (INPUT_BUDGET_CAP_MS / 50), 6);
  });

  it('never enters walls under random input (property test)', () => {
    const w = makeWorld();
    const rng = new Rng(7);
    for (let i = 0; i < 6; i++) w.addHero({ id: `h${i}`, team: i < 3 ? 'blue' : 'red' });
    let seq = 0;
    let dir = new Map<string, { x: number; y: number }>();
    for (let t = 0; t < 2000; t++) {
      seq++;
      for (const h of w.heroes.values()) {
        if (t % 15 === 0 || !dir.has(h.id)) {
          const dx = rng.int(-1, 1);
          const dy = rng.int(-1, 1);
          dir.set(h.id, { x: dx, y: dy });
        }
        const d = dir.get(h.id)!;
        w.enqueueInput(h.id, input(seq, d.x, d.y));
      }
      w.step();
      for (const h of w.heroes.values()) {
        expect(circleHitsWall(w.grid, h.x, h.y, h.radius)).toBe(false);
        expect(h.x).toBeGreaterThan(TILE);
        expect(h.y).toBeGreaterThan(TILE);
        expect(h.x).toBeLessThan(w.widthPx - TILE);
        expect(h.y).toBeLessThan(w.heightPx - TILE);
      }
    }
  });

  it('is deterministic for the same seed and inputs', () => {
    const run = () => {
      const w = new World({ map: TEST_MAP, seed: 99 });
      w.addHero({ id: 'a', team: 'blue' });
      for (let s = 1; s <= 300; s++) {
        const a = w.rng.next() * Math.PI * 2;
        w.enqueueInput('a', input(s, Math.cos(a), Math.sin(a)));
        w.step();
      }
      const h = w.heroes.get('a')!;
      return [h.x, h.y, h.facing];
    };
    expect(run()).toEqual(run());
  });

  it('clamps aim into the map', () => {
    const w = makeWorld();
    const h = w.addHero({ id: 'a', team: 'blue' });
    w.enqueueInput('a', input(1, 0, 0, { x: -500, y: 1e9 }));
    w.step();
    expect(h.aim).toEqual({ x: 0, y: w.heightPx });
  });
});

describe('World – performance', () => {
  it('steps 6 moving heroes on the real map well under 5ms per tick', () => {
    const w = new World({ map: RIFT_MAP, seed: 3 });
    for (let i = 0; i < 6; i++) w.addHero({ id: `h${i}`, team: i < 3 ? 'blue' : 'red' });
    const t0 = performance.now();
    const N = 1000;
    for (let s = 1; s <= N; s++) {
      for (const h of w.heroes.values()) w.enqueueInput(h.id, input(s, s % 40 < 20 ? 1 : -1, s % 60 < 30 ? -1 : 1));
      w.step();
    }
    const avg = (performance.now() - t0) / N;
    expect(avg).toBeLessThan(5);
  });
});
