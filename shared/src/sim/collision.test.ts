import { describe, expect, it } from 'vitest';
import { buildCollisionGrid, circleHitsWall, findFreeSpot, moveCircle, resolveCircle } from './collision';
import { normalizeMove, stepMove } from './movement';

const TS = 48;
// 10×8 tiles, border walls, wall tile at (4,3), diagonal pair (2,5)/(3,6)... (row 6 is floor)
const tiles = [
  '##########',
  '#........#',
  '#........#',
  '#...#....#',
  '#........#',
  '#.#......#',
  '#..#.....#',
  '##########',
];
const grid = buildCollisionGrid({ cols: 10, rows: 8, tileSize: TS, tiles });
const R = 22;

describe('collision grid', () => {
  it('treats walls and out-of-bounds as blocked', () => {
    expect(circleHitsWall(grid, 2.5 * TS, 2.5 * TS, R)).toBe(false);
    expect(circleHitsWall(grid, 4.5 * TS, 3.5 * TS, R)).toBe(true);
    expect(circleHitsWall(grid, -100, -100, R)).toBe(true);
  });

  it('stops at a wall face', () => {
    // walk right toward the right border wall (x = 9*48 = 432)
    let p = { x: 7 * TS, y: 1.5 * TS };
    for (let i = 0; i < 20; i++) p = moveCircle(grid, p, 20, 0, R);
    expect(p.x).toBeCloseTo(9 * TS - R, 5);
    expect(circleHitsWall(grid, p.x, p.y, R)).toBe(false);
  });

  it('slides along a wall when moving diagonally into it', () => {
    // hug the top border (y = 48) and move up-right: x must keep increasing
    let p = { x: 2 * TS, y: TS + R + 1 };
    const startX = p.x;
    for (let i = 0; i < 10; i++) p = moveCircle(grid, p, 10, -10, R);
    expect(p.x).toBeCloseTo(startX + 100, 3);
    expect(p.y).toBeCloseTo(TS + R, 5);
  });

  it('slides smoothly across the seam between two wall tiles (no snag)', () => {
    let p = { x: 1.5 * TS, y: TS + R };
    for (let i = 0; i < 30; i++) {
      const next = moveCircle(grid, p, 5, -5, R);
      expect(next.x - p.x).toBeCloseTo(5, 3);
      p = next;
    }
  });

  it('does not cross a zero-width diagonal gap between two corner-touching walls', () => {
    // walls (2,5) and (3,6) touch at corner (3*48, 6*48). Approach from the top-right side
    // (tile (3,5)) moving down-left through the corner.
    let p = { x: 3.5 * TS, y: 5.5 * TS };
    for (let i = 0; i < 40; i++) p = moveCircle(grid, p, -8, 8, R);
    // never ends up in the bottom-left pocket (tile (2,6))
    expect(!(p.x < 3 * TS && p.y > 6 * TS)).toBe(true);
    expect(circleHitsWall(grid, p.x, p.y, R)).toBe(false);
  });

  it('cannot tunnel through a 1-tile wall with a huge step', () => {
    const p = moveCircle(grid, { x: 3.5 * TS, y: 3.5 * TS }, 300, 0, R);
    expect(p.x).toBeLessThan(4 * TS);
  });

  it('resolveCircle pushes an embedded circle out', () => {
    const p = resolveCircle(grid, 4 * TS + 5, 3.5 * TS, R);
    expect(circleHitsWall(grid, p.x, p.y, R)).toBe(false);
  });

  it('findFreeSpot moves a spawn out of a wall', () => {
    const p = findFreeSpot(grid, 4.5 * TS, 3.5 * TS, R);
    expect(circleHitsWall(grid, p.x, p.y, R)).toBe(false);
  });
});

describe('movement', () => {
  it('normalizes move vectors and rejects garbage', () => {
    expect(normalizeMove({ x: 3, y: 4 })).toEqual({ x: 0.6, y: 0.8 });
    expect(normalizeMove({ x: NaN, y: 1 })).toEqual({ x: 0, y: 0 });
    expect(normalizeMove('nope')).toEqual({ x: 0, y: 0 });
    expect(normalizeMove({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(normalizeMove({ x: 1e9, y: 0 })).toEqual({ x: 1, y: 0 });
  });

  it('stepMove moves speed × dt', () => {
    const p = stepMove(grid, { x: 2 * TS, y: 2 * TS }, { x: 1, y: 0 }, 340, 50, R);
    expect(p.x - 2 * TS).toBeCloseTo(17, 6);
  });

  it('is deterministic', () => {
    const run = () => {
      let p = { x: 1.5 * TS, y: 1.5 * TS };
      for (let i = 0; i < 200; i++) {
        const a = (i * 0.37) % (Math.PI * 2);
        p = stepMove(grid, p, { x: Math.cos(a), y: Math.sin(a) }, 340, 50, R);
      }
      return p;
    };
    expect(run()).toEqual(run());
  });
});
