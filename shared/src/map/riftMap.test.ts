import { describe, expect, it } from 'vitest';
import { JUNGLE_LEASH_RANGE, MAP_COLS, MAP_ROWS, TEAM_SIZE, TILE } from '../constants';
import type { Vec2 } from '../types/common';
import { RIFT_COLLISION, RIFT_MAP, buildCollision, flipPoint, isWalkableAt, mirrorPoint } from './index';

const M = RIFT_MAP;
const LAST = M.cols - 1;
const eq = (a: Vec2, b: Vec2): void => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const tileOf = (p: Vec2): [number, number] => [Math.floor(p.x / TILE), Math.floor(p.y / TILE)];
const LANES = ['top', 'mid', 'bot'] as const;
const TEAMS = ['blue', 'red'] as const;

/** Flood fill over walkable tiles (4-neighbour). */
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

/** Length of the walkable run through (c, r) along direction (dc, dr). */
function run(c: number, r: number, dc: number, dr: number): number {
  let n = 1;
  for (const sign of [1, -1]) {
    for (let s = 1; ; s++) {
      const ch = M.tiles[r + dr * s * sign]?.[c + dc * s * sign];
      if (ch === undefined || ch === '#') break;
      n++;
    }
  }
  return n;
}

describe('map dimensions and layers', () => {
  it('is an 80x80 square matching constants and tile grid size', () => {
    expect(MAP_COLS).toBe(80);
    expect(MAP_ROWS).toBe(80);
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
    for (let i = 0; i < M.cols; i++) {
      expect(M.tiles[0]![i]).toBe('#');
      expect(M.tiles[M.rows - 1]![i]).toBe('#');
      expect(M.tiles[i]![0]).toBe('#');
      expect(M.tiles[i]![M.cols - 1]).toBe('#');
    }
  });

  it('has lanes top, mid, bot', () => {
    expect(M.lanes.map((l) => l.id)).toEqual(['top', 'mid', 'bot']);
  });
});

describe('connectivity', () => {
  const walkTotal = RIFT_COLLISION.reduce((a, b) => a + b, 0);

  for (const team of TEAMS) {
    it(`everything walkable is reachable from the ${team} fountain`, () => {
      const [fc, fr] = tileOf(M.bases[team].fountain);
      const { count, seen } = flood(fc, fr);
      expect(count).toBe(walkTotal);
      const reach = (p: Vec2, what: string): void => {
        const [c, r] = tileOf(p);
        expect(seen[r * M.cols + c], what).toBe(1);
      };
      reach(M.bases.red.nexus, 'red nexus');
      reach(M.bases.blue.nexus, 'blue nexus');
      for (const c of M.camps) reach(c.pos, c.id);
      for (const t of M.towers) reach(t.pos, t.id);
      for (const l of M.lanes) for (const tm of TEAMS) l.waypoints[tm].forEach((w, i) => reach(w, `${l.id}-${tm}-${i}`));
    });
  }

  it('the jungle is reachable from every lane side: 3 entrances per lane wall', () => {
    const open = (c: number, r: number): boolean => M.tiles[r]![c] !== '#';
    const gaps = (cells: Array<[number, number]>): number => {
      let g = 0;
      let inGap = false;
      for (const [c, r] of cells) {
        const o = open(c, r);
        if (o && !inGap) g++;
        inGap = o;
      }
      return g;
    };
    const span = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, i) => a + i);
    // Skip the river corners and the base blocks (rows/cols 14..61 / 18..65).
    expect(gaps(span(14, 61).map((r) => [9, r] as [number, number]))).toBe(3); // top lane, left wall
    expect(gaps(span(14, 61).map((c) => [c, 9] as [number, number]))).toBe(3); // top lane, top wall
    expect(gaps(span(18, 65).map((c) => [c, 69] as [number, number]))).toBe(3); // bot lane, bottom wall
    expect(gaps(span(18, 65).map((r) => [69, r] as [number, number]))).toBe(3); // bot lane, right wall
  });

  it('lanes are wide: >= 6 tiles for top/bot, >= 6 for mid, at every waypoint', () => {
    for (const lane of M.lanes) {
      for (const team of TEAMS) {
        for (const w of lane.waypoints[team]) {
          const [c, r] = tileOf(w);
          const horiz = run(c, r, 1, 0);
          const vert = run(c, r, 0, 1);
          expect(Math.max(horiz, vert), `${lane.id} ${team} (${c},${r})`).toBeGreaterThanOrEqual(6);
        }
      }
    }
  });
});

describe('neutral river', () => {
  it('runs along the main diagonal, ~4-5 tiles across, joining the top and bot lane corners', () => {
    for (let c = 10; c <= 69; c++) {
      for (let d = -2; d <= 2; d++) expect(M.tiles[c + d]![c]).not.toBe('#');
    }
    // lane corners are floor right next to the river ends
    expect(M.tiles[5]![5]).toBe('.');
    expect(M.tiles[74]![74]).toBe('.');
    expect(M.tiles[9]![9]).toBe('~');
    expect(M.tiles[70]![70]).toBe('~');
  });

  it('never enters a base', () => {
    for (let r = 0; r < M.rows; r++) {
      for (let c = 0; c < M.cols; c++) {
        const inBase = (c <= 17 && r >= 62) || (c >= 62 && r <= 17);
        if (inBase) expect(M.tiles[r]![c], `(${c},${r})`).not.toBe('~');
      }
    }
  });

  it('has no minion path along it: only the mid crossing touches river tiles, and lane corners do not', () => {
    for (const lane of M.lanes) {
      for (const team of TEAMS) {
        for (const w of lane.waypoints[team]) {
          const [c, r] = tileOf(w);
          if (lane.id === 'mid') continue;
          expect(M.tiles[r]![c]).not.toBe('~');
        }
      }
    }
  });
});

describe('points are on walkable ground', () => {
  const walkable = (p: Vec2): boolean => isWalkableAt(M, p.x, p.y);

  it('waypoints', () => {
    for (const lane of M.lanes) {
      for (const team of TEAMS) {
        expect(lane.waypoints[team].length).toBeGreaterThanOrEqual(2);
        for (const w of lane.waypoints[team]) expect(walkable(w)).toBe(true);
      }
    }
  });

  it('consecutive waypoints have a clear straight line (no wall crossing)', () => {
    for (const lane of M.lanes) {
      for (const team of TEAMS) {
        const wp = lane.waypoints[team];
        for (let i = 0; i + 1 < wp.length; i++) {
          const a = wp[i]!;
          const b = wp[i + 1]!;
          const steps = Math.ceil(dist(a, b) / (TILE / 2));
          for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            expect(walkable({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }), `${lane.id} ${team} seg ${i}`).toBe(true);
          }
        }
      }
    }
  });

  it('paths start at own minion spawn and end at enemy nexus', () => {
    for (const lane of M.lanes) {
      for (const team of TEAMS) {
        const enemy = team === 'blue' ? 'red' : 'blue';
        const wp = lane.waypoints[team];
        eq(wp[0]!, M.bases[team].minionSpawn[lane.id]);
        eq(wp[wp.length - 1]!, M.bases[enemy].nexus);
      }
    }
  });

  it('bases, towers, camps', () => {
    for (const team of TEAMS) {
      const b = M.bases[team];
      for (const p of [b.nexus, b.fountain, ...b.heroSpawns, b.minionSpawn.top, b.minionSpawn.mid, b.minionSpawn.bot]) {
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

  it('camps have a 5x5 clear area (no walls) around them', () => {
    for (const c of M.camps) {
      if (c.campDefId === 'boss') continue;
      const [tc, tr] = tileOf(c.pos);
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) expect(M.tiles[tr + dr]![tc + dc], c.id).not.toBe('#');
    }
  });
});

describe('content counts (GAME_DESIGN §5)', () => {
  it('towers: per team 2 per lane (3 lanes) + 1 nexus tower; unique ids', () => {
    expect(new Set(M.towers.map((t) => t.id)).size).toBe(M.towers.length);
    for (const team of TEAMS) {
      const mine = M.towers.filter((t) => t.team === team);
      expect(mine).toHaveLength(7);
      for (const lane of LANES) {
        expect(mine.filter((t) => t.lane === lane && t.tier === 'outer')).toHaveLength(1);
        expect(mine.filter((t) => t.lane === lane && t.tier === 'inner')).toHaveLength(1);
      }
      expect(mine.filter((t) => t.lane === 'base' && t.tier === 'nexus')).toHaveLength(1);
    }
  });

  it('camps: 8 normal, 2 red buff, 2 blue buff, 1 boss; 4 normal + 1 of each buff per team', () => {
    const n = (d: string): number => M.camps.filter((c) => c.campDefId === d).length;
    expect(n('normal')).toBe(8);
    expect(n('redBuff')).toBe(2);
    expect(n('blueBuff')).toBe(2);
    expect(n('boss')).toBe(1);
    expect(new Set(M.camps.map((c) => c.id)).size).toBe(M.camps.length);
    // blue half = below the river (row > col)
    const blueHalf = M.camps.filter((c) => c.campDefId !== 'boss' && c.pos.y > c.pos.x);
    expect(blueHalf.filter((c) => c.campDefId === 'normal')).toHaveLength(4);
    // blue buff in the top-lane quadrant (above the mid line), red buff in the bot-lane quadrant
    const bb = blueHalf.find((c) => c.campDefId === 'blueBuff')!;
    const rb = blueHalf.find((c) => c.campDefId === 'redBuff')!;
    expect((bb.pos.x + bb.pos.y) / TILE).toBeLessThan(M.cols);
    expect((rb.pos.x + rb.pos.y) / TILE).toBeGreaterThan(M.cols);
  });

  it('the boss sits on the river axis, off the crossing, outside the mid lane leash', () => {
    const boss = M.camps.find((c) => c.campDefId === 'boss')!;
    expect(boss.pos.x).toBeCloseTo(boss.pos.y, 6);
    expect(Math.abs(boss.pos.x - (M.cols * TILE) / 2)).toBeGreaterThan(8 * TILE);
    const mid = M.lanes.find((l) => l.id === 'mid')!;
    for (const team of TEAMS) {
      const wp = mid.waypoints[team];
      for (let i = 0; i + 1 < wp.length; i++) {
        const a = wp[i]!;
        const b = wp[i + 1]!;
        for (let s = 0; s <= 40; s++) {
          const t = s / 40;
          const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          expect(dist(p, boss.pos)).toBeGreaterThan(JUNGLE_LEASH_RANGE);
        }
      }
    }
  });

  it('has bushes and river tiles', () => {
    expect(M.tiles.join('')).toContain('"');
    expect(M.tiles.join('')).toContain('~');
  });
});

describe('symmetry', () => {
  it('tiles are symmetric across the main diagonal (blue <-> red)', () => {
    for (let r = 0; r < M.rows; r++) for (let c = 0; c < M.cols; c++) expect(M.tiles[c]![r]).toBe(M.tiles[r]![c]);
  });

  it('tiles are symmetric across the second diagonal (top lane <-> bot lane)', () => {
    for (let r = 0; r < M.rows; r++) for (let c = 0; c < M.cols; c++) expect(M.tiles[LAST - c]![LAST - r]).toBe(M.tiles[r]![c]);
  });

  it('bases mirror', () => {
    const { blue, red } = M.bases;
    eq(red.nexus, mirrorPoint(blue.nexus));
    eq(red.fountain, mirrorPoint(blue.fountain));
    blue.heroSpawns.forEach((p, i) => eq(red.heroSpawns[i]!, mirrorPoint(p)));
    for (const l of LANES) eq(red.minionSpawn[l], mirrorPoint(blue.minionSpawn[l]));
  });

  it('towers mirror and keep their lane id', () => {
    for (const t of M.towers.filter((x) => x.team === 'blue')) {
      const twin = M.towers.find((x) => x.team === 'red' && x.lane === t.lane && x.tier === t.tier)!;
      expect(twin).toBeDefined();
      eq(twin.pos, mirrorPoint(t.pos));
    }
  });

  it('camps mirror (boss lies on the axis)', () => {
    for (const c of M.camps) {
      const m = mirrorPoint(c.pos);
      const twin = M.camps.find((o) => o.campDefId === c.campDefId && Math.abs(o.pos.x - m.x) < 1e-6 && Math.abs(o.pos.y - m.y) < 1e-6);
      expect(twin, c.id).toBeDefined();
    }
  });

  it('red camps in blue-half quadrants map to the same quadrant roles', () => {
    // west normals/buff and their bot-side images (second diagonal)
    const byId = (id: string): Vec2 => M.camps.find((c) => c.id === id)!.pos;
    eq(byId('camp-red-buff-w'), flipPoint(byId('camp-blue-buff-w')));
    eq(byId('camp-normal-c-w'), flipPoint(byId('camp-normal-a-w')));
    eq(byId('camp-normal-d-w'), flipPoint(byId('camp-normal-b-w')));
  });

  it('lane waypoints mirror with the same lane id', () => {
    for (const lane of M.lanes) lane.waypoints.blue.forEach((p, i) => eq(lane.waypoints.red[i]!, mirrorPoint(p)));
  });

  it('nexus -> outer/inner tower distance is equal on top and bot lanes (per team)', () => {
    for (const team of TEAMS) {
      const nexus = M.bases[team].nexus;
      const d = (lane: string, tier: string): number =>
        dist(nexus, M.towers.find((t) => t.team === team && t.lane === lane && t.tier === tier)!.pos);
      expect(d('top', 'outer')).toBeCloseTo(d('bot', 'outer'), 6);
      expect(d('top', 'inner')).toBeCloseTo(d('bot', 'inner'), 6);
      for (const lane of LANES) expect(d(lane, 'outer')).toBeGreaterThan(d(lane, 'inner'));
    }
  });

  it('blue is bottom-left, red is top-right', () => {
    const half = (M.cols * TILE) / 2;
    expect(M.bases.blue.nexus.x).toBeLessThan(half);
    expect(M.bases.blue.nexus.y).toBeGreaterThan(half);
    expect(M.bases.red.nexus.x).toBeGreaterThan(half);
    expect(M.bases.red.nexus.y).toBeLessThan(half);
  });
});
