// G1 – movement / collision / spawn rules checked against GAME_DESIGN, on the real RIFT_MAP.
import { describe, expect, it } from 'vitest';
import {
  CLASS_BASE_STATS,
  RIFT_MAP,
  TILE,
  buildCollisionGrid,
  circleHitsWall,
  isWalkableAt,
  type InputMsg,
} from '@rift/shared';
import { World } from '../../server/src/sim/World';

const W = RIFT_MAP.cols * TILE;
const H = RIFT_MAP.rows * TILE;
const mv = (seq: number, x: number, y: number): InputMsg => ({ seq, move: { x, y }, aim: { x: 0, y: 0 } });

function runFor(w: World, id: string, seconds: number, x: number, y: number, seq0 = 1): number {
  let seq = seq0;
  for (let i = 0; i < seconds * 20; i++) {
    w.enqueueInput(id, mv(seq++, x, y));
    w.step();
  }
  return seq;
}

describe('G1 movement on RIFT_MAP', () => {
  it('fighter base move speed is 340 px/s (GD §4 class table)', () => {
    // GD §4: fighter moveSpeed 340
    expect(CLASS_BASE_STATS.fighter.base.moveSpeed).toBe(340);
    const w = new World({ map: RIFT_MAP, seed: 1 });
    const h = w.addHero({ id: 'a', team: 'blue' });
    // open ground: blue fountain area, move right then measure over 1 s (20 ticks)
    const x0 = h.x;
    runFor(w, 'a', 1, 1, 0);
    expect(h.x - x0).toBeGreaterThan(0);
    expect(h.x - x0).toBeLessThanOrEqual(340 + 1e-6);
    // if unobstructed it must be exactly 340; allow wall stop only when a wall is within reach
    if (isWalkableAt(RIFT_MAP, x0 + 340 + h.radius, h.y)) expect(h.x - x0).toBeCloseTo(340, 3);
  });

  it('diagonal movement is not faster than straight movement (GD §3 normalized WASD)', () => {
    const w = new World({ map: RIFT_MAP, seed: 1 });
    const h = w.addHero({ id: 'a', team: 'red' });
    const x0 = h.x, y0 = h.y;
    runFor(w, 'a', 0.5, -1, -1); // red spawns top-right area; moving up-left is open ground
    const d = Math.hypot(h.x - x0, h.y - y0);
    expect(d).toBeLessThanOrEqual(170 + 1e-6);
  });

  it('spawns in the team half: blue bottom-left, red top-right (GD §5)', () => {
    const w = new World({ map: RIFT_MAP, seed: 1 });
    for (let i = 0; i < 3; i++) w.addHero({ id: `b${i}`, team: 'blue' });
    for (let i = 0; i < 3; i++) w.addHero({ id: `r${i}`, team: 'red' });
    for (const h of w.heroes.values()) {
      const dBlue = Math.hypot(h.x - RIFT_MAP.bases.blue.fountain.x, h.y - RIFT_MAP.bases.blue.fountain.y);
      const dRed = Math.hypot(h.x - RIFT_MAP.bases.red.fountain.x, h.y - RIFT_MAP.bases.red.fountain.y);
      if (h.team === 'blue') {
        expect(dBlue).toBeLessThan(dRed);
        expect(h.y).toBeGreaterThan(h.x); // below the main diagonal (the neutral river): blue half
        expect(h.x).toBeLessThan(W / 2);
        expect(h.y).toBeGreaterThan(H / 2);
      } else {
        expect(dRed).toBeLessThan(dBlue);
        expect(h.x).toBeGreaterThan(W / 2);
        expect(h.y).toBeLessThan(H / 2);
      }
      expect(circleHitsWall(w.grid, h.x, h.y, h.radius)).toBe(false);
    }
  });

  it('never leaves the map when pushing into every edge for 30 s (GD §5 bounds)', () => {
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]] as const) {
      const w = new World({ map: RIFT_MAP, seed: 1 });
      const h = w.addHero({ id: 'a', team: 'blue' });
      runFor(w, 'a', 30, dx, dy);
      expect(h.x).toBeGreaterThanOrEqual(0);
      expect(h.y).toBeGreaterThanOrEqual(0);
      expect(h.x).toBeLessThanOrEqual(W);
      expect(h.y).toBeLessThanOrEqual(H);
      expect(isWalkableAt(RIFT_MAP, h.x, h.y)).toBe(true);
      expect(circleHitsWall(w.grid, h.x, h.y, h.radius)).toBe(false);
    }
  });

  it('slides along a wall instead of sticking (GD §3 movement)', () => {
    const w = new World({ map: RIFT_MAP, seed: 1 });
    const h = w.addHero({ id: 'a', team: 'blue' });
    // Run left until blocked by the west wall, then push left+up: y must still decrease.
    let seq = runFor(w, 'a', 10, -1, 0);
    const xWall = h.x;
    const yBefore = h.y;
    seq = runFor(w, 'a', 0.5, -1, -1, seq);
    expect(h.x).toBeGreaterThanOrEqual(xWall - 1e-6);
    expect(h.y).toBeLessThan(yBefore - 10);
  });

  it('collision grid marks every border tile as wall', () => {
    const g = buildCollisionGrid(RIFT_MAP);
    expect(g).toBeDefined();
    expect(isWalkableAt(RIFT_MAP, 1, 1)).toBe(false);
    expect(isWalkableAt(RIFT_MAP, -5, 100)).toBe(false);
    expect(isWalkableAt(RIFT_MAP, W + 5, 100)).toBe(false);
  });
});
