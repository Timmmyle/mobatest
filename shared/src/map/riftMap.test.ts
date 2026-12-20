import { describe, expect, it } from 'vitest';
import { MAP_COLS, MAP_ROWS, TEAM_SIZE, TILE } from '../constants';
import type { Vec2 } from '../types/common';
import { RIFT_COLLISION, RIFT_MAP, buildCollision, isWalkableAt, mirrorPoint } from './index';

const M = RIFT_MAP;
const eq = (a: Vec2, b: Vec2): void => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Flood fill over walkable tiles (4-neighbour). Returns visited count and set. */
function flood(startCol: number, startRow: number): { count: number; seen: Uint8Array } {
  const seen = new Uint8Array(M.cols * M.rows);
  const stack = [startRow * M.cols + startCol];
  seen[stack[0]!] = 1;
  let count = 0;
  while (stack.length) {
    const i = stack.pop()!;
    count++;
    const c = i % M.cols;
    const r = (i - c) / M.cols;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= M.cols || nr >= M.rows) continue;
      const j = nr * M.cols + nc;
      if (!RIFT_COLLISION[j] || seen[j]) continue;
      seen[j] = 1;
      stack.push(j);
    }
  }
  return { count, seen };
}

describe('map dimensions and layers', () => {
  it('matches constants and tile grid size', () => {
    expect(M.cols).toBe(MAP_COLS);
    expect(M.rows).toBe(MAP_ROWS);
    expect(M.tileSize).toBe(TILE);
    expect(M.tiles).toHaveLength(M.rows);
    for (const row of M.tiles) expect(row).toHaveLength(M.cols);
    expect(M.tiles.join('')).toMatch(/^[#.,"~]+$/);
  });

  it('collision grid derives from tiles', () => {
    expect(buildCollision(M)).toEqual(RIFT_COLLISION);
    expect(RIFT_COLLISION).toHaveLength(M.cols * M.rows);
  });

  it('border is wall (units cannot leave the map)', () => {
    for (let c = 0; c < M.cols; c++) {
      expect(M.tiles[0]![c]).toBe('#');
      expect(M.tiles[M.rows - 1]![c]).toBe('#');
    }
    for (let r = 0; r < M.rows; r++) {
      expect(M.tiles[r]![M.cols - 1]).toBe('#');
    }
  });
});

describe('connectivity', () => {
  it('all walkable tiles form one connected region', () => {
    const total = RIFT_COLLISION.reduce((a, b) => a + b, 0);
    const n = M.bases.blue.nexus;
    const { count, seen } = flood(Math.floor(n.x / TILE), Math.floor(n.y / TILE));
    expect(count).toBe(total);
    // red nexus reached from blue nexus
    const rn = M.bases.red.nexus;
    expect(seen[Math.floor(rn.y / TILE) * M.cols + Math.floor(rn.x / TILE)]).toBe(1);
  });

  it('each jungle half has 2-3 entrances from the lanes', () => {
    const walk = (c: number, r: number): boolean => M.tiles[r]![c] !== '#';
    const gaps = (fixed: number, from: number, to: number, vertical: boolean): number => {
      let g = 0;
      let inGap = false;
      for (let i = from; i <= to; i++) {
        const open = vertical ? walk(fixed, i) : walk(i, fixed);
        if (open && !inGap) g++;
        inGap = open;
      }
      return g;
    };
    const half = M.cols / 2;
    // blue half: top-lane vertical wall (col 10), top-lane horizontal wall (row 10), bot-lane wall (row 48)
    const blueSide = gaps(10, 12, 40, true) + gaps(10, 11, half - 1, false) + gaps(48, 19, half - 1, false);
    // red half: bot-lane vertical wall (col 79), bot-lane horizontal wall (row 48), top-lane wall (row 10)
    const redSide = gaps(79, 19, 47, true) + gaps(48, half, 78, false) + gaps(10, half, 71, false);
    expect(blueSide).toBeGreaterThanOrEqual(2);
    expect(blueSide).toBeLessThanOrEqual(3);
    expect(redSide).toBe(blueSide);
  });

  it('lanes are at least 5 tiles wide at every waypoint', () => {
    for (const lane of M.lanes) {
      for (const team of ['blue', 'red'] as const) {
        for (const w of lane.waypoints[team]) {
          const c = Math.floor(w.x / TILE);
          const r = Math.floor(w.y / TILE);
          const w1 = Math.max(run(c, r, 1, 0), run(c, r, 0, 1));
          expect(w1).toBeGreaterThanOrEqual(5);
        }
      }
    }
  });
});

/** Length of the walkable run through (c, r) along direction (dc, dr). */
function run(c: number, r: number, dc: number, dr: number): number {
  let n = 1;
  for (let s = 1; ; s++) {
    const cc = c + dc * s;
    const rr = r + dr * s;
    if (M.tiles[rr]?.[cc] === undefined || M.tiles[rr]![cc] === '#') break;
    n++;
  }
  for (let s = 1; ; s++) {
    const cc = c - dc * s;
    const rr = r - dr * s;
    if (M.tiles[rr]?.[cc] === undefined || M.tiles[rr]![cc] === '#') break;
    n++;
  }
  return n;
}

describe('points are on walkable ground', () => {
  const walkable = (p: Vec2): boolean => isWalkableAt(M, p.x, p.y);

  it('waypoints', () => {
    for (const lane of M.lanes) {
      for (const team of ['blue', 'red'] as const) {
        expect(lane.waypoints[team].length).toBeGreaterThanOrEqual(2);
        for (const w of lane.waypoints[team]) expect(walkable(w)).toBe(true);
      }
    }
  });

  it('consecutive waypoints have a clear straight line (no wall crossing)', () => {
    for (const lane of M.lanes) {
      for (const team of ['blue', 'red'] as const) {
        const wp = lane.waypoints[team];
        for (let i = 0; i + 1 < wp.length; i++) {
          const a = wp[i]!;
          const b = wp[i + 1]!;
          const steps = Math.ceil(dist(a, b) / (TILE / 2));
          for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            expect(walkable({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })).toBe(true);
          }
        }
      }
    }
  });

  it('paths start at own minion spawn and end at enemy nexus', () => {
    for (const lane of M.lanes) {
      for (const team of ['blue', 'red'] as const) {
        const enemy = team === 'blue' ? 'red' : 'blue';
        const wp = lane.waypoints[team];
        eq(wp[0]!, M.bases[team].minionSpawn[lane.id]);
        eq(wp[wp.length - 1]!, M.bases[enemy].nexus);
      }
    }
  });

  it('bases, towers, camps', () => {
    for (const team of ['blue', 'red'] as const) {
      const b = M.bases[team];
      for (const p of [b.nexus, b.fountain, ...b.heroSpawns, b.minionSpawn.top, b.minionSpawn.bot]) {
        expect(walkable(p)).toBe(true);
      }
      expect(b.heroSpawns).toHaveLength(TEAM_SIZE);
    }
    for (const t of M.towers) expect(walkable(t.pos)).toBe(true);
    for (const c of M.camps) {
      expect(walkable(c.pos)).toBe(true);
      for (const s of c.spawns ?? []) expect(walkable(s)).toBe(true);
    }
  });
});

describe('content counts (GAME_DESIGN §5)', () => {
  it('towers: per team 2 per lane + 1 base tower; unique ids', () => {
    expect(new Set(M.towers.map((t) => t.id)).size).toBe(M.towers.length);
    for (const team of ['blue', 'red'] as const) {
      const mine = M.towers.filter((t) => t.team === team);
      expect(mine).toHaveLength(5);
      for (const lane of ['top', 'bot'] as const) {
        expect(mine.filter((t) => t.lane === lane && t.tier === 'outer')).toHaveLength(1);
        expect(mine.filter((t) => t.lane === lane && t.tier === 'inner')).toHaveLength(1);
      }
      expect(mine.filter((t) => t.lane === 'base' && t.tier === 'nexus')).toHaveLength(1);
    }
  });

  it('camps: 4 normal, 2 red buff, 2 blue buff, 1 boss', () => {
    const n = (d: string): number => M.camps.filter((c) => c.campDefId === d).length;
    expect(n('normal')).toBe(4);
    expect(n('redBuff')).toBe(2);
    expect(n('blueBuff')).toBe(2);
    expect(n('boss')).toBe(1);
    expect(new Set(M.camps.map((c) => c.id)).size).toBe(M.camps.length);
  });

  it('has bushes and river tiles', () => {
    expect(M.tiles.join('')).toContain('"');
    expect(M.tiles.join('')).toContain('~');
  });
});

describe('central symmetry', () => {
  it('tiles are point-symmetric', () => {
    for (let r = 0; r < M.rows; r++) {
      for (let c = 0; c < M.cols; c++) {
        expect(M.tiles[M.rows - 1 - r]![M.cols - 1 - c]).toBe(M.tiles[r]![c]);
      }
    }
  });

  it('bases mirror', () => {
    const { blue, red } = M.bases;
    eq(red.nexus, mirrorPoint(blue.nexus));
    eq(red.fountain, mirrorPoint(blue.fountain));
    blue.heroSpawns.forEach((p, i) => eq(red.heroSpawns[i]!, mirrorPoint(p)));
    eq(red.minionSpawn.top, mirrorPoint(blue.minionSpawn.bot));
    eq(red.minionSpawn.bot, mirrorPoint(blue.minionSpawn.top));
  });

  it('towers mirror (lanes swap under point reflection)', () => {
    for (const t of M.towers.filter((x) => x.team === 'blue')) {
      const lane = t.lane === 'base' ? 'base' : t.lane === 'top' ? 'bot' : 'top';
      const twin = M.towers.find((x) => x.team === 'red' && x.lane === lane && x.tier === t.tier)!;
      expect(twin).toBeDefined();
      eq(twin.pos, mirrorPoint(t.pos));
    }
  });

  it('camps mirror (boss sits at the center)', () => {
    for (const c of M.camps) {
      const twin = M.camps.find((o) => {
        const m = mirrorPoint(c.pos);
        return o.campDefId === c.campDefId && Math.abs(o.pos.x - m.x) < 1e-6 && Math.abs(o.pos.y - m.y) < 1e-6;
      });
      expect(twin, c.id).toBeDefined();
    }
    const boss = M.camps.find((c) => c.campDefId === 'boss')!;
    eq(boss.pos, { x: (M.cols * TILE) / 2, y: (M.rows * TILE) / 2 });
  });

  it('lane waypoints mirror', () => {
    for (const lane of M.lanes) {
      const other = M.lanes.find((l) => l.id !== lane.id)!;
      lane.waypoints.blue.forEach((p, i) => eq(other.waypoints.red[i]!, mirrorPoint(p)));
    }
  });

  it('nexus -> outer tower distance is equal on both lanes (and inner, per team)', () => {
    for (const team of ['blue', 'red'] as const) {
      const nexus = M.bases[team].nexus;
      const d = (lane: string, tier: string): number =>
        dist(nexus, M.towers.find((t) => t.team === team && t.lane === lane && t.tier === tier)!.pos);
      expect(d('top', 'outer')).toBeCloseTo(d('bot', 'outer'), 6);
      expect(d('top', 'inner')).toBeCloseTo(d('bot', 'inner'), 6);
      expect(d('top', 'outer')).toBeGreaterThan(d('top', 'inner'));
    }
  });

  it('blue is bottom-left, red is top-right', () => {
    expect(M.bases.blue.nexus.x).toBeLessThan((M.cols * TILE) / 2);
    expect(M.bases.blue.nexus.y).toBeGreaterThan((M.rows * TILE) / 2);
    expect(M.bases.red.nexus.x).toBeGreaterThan((M.cols * TILE) / 2);
    expect(M.bases.red.nexus.y).toBeLessThan((M.rows * TILE) / 2);
  });
});
