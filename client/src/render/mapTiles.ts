import type { MapDef } from '@rift/shared';

/** Which picture goes on which tile. Pure logic, drawn by mapRenderer.ts. */

export type Side = 'n' | 's' | 'w' | 'e';
export type Corner = 'nw' | 'ne' | 'sw' | 'se';

const SIDES: readonly (readonly [Side, number, number])[] = [['n', 0, -1], ['s', 0, 1], ['w', -1, 0], ['e', 1, 0]];
const CORNERS: readonly (readonly [Corner, Side, Side, number, number])[] = [
  ['nw', 'n', 'w', -1, -1], ['ne', 'n', 'e', 1, -1], ['sw', 's', 'w', -1, 1], ['se', 's', 'e', 1, 1],
];

export function hash(c: number, r: number, k: number): number {
  let h = (c * 374761393 + r * 668265263 + k * 2147483647) >>> 0;
  h = ((h ^ (h >>> 13)) * 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export const tileAt = (map: MapDef, c: number, r: number): string => map.tiles[r]?.[c] ?? '#';

export interface Borders { edges: Side[]; diags: Corner[]; corners: Corner[] }

/**
 * Where a tile is bordered by another kind of ground (`other` says which tiles count). Two open sides next to each
 * other become one diagonal cut, so the staircase of a diagonal lane or river reads as a straight slanted bank.
 */
export function bordersOf(c: number, r: number, other: (c: number, r: number) => boolean): Borders {
  const openAt = (x: number, y: number): Set<Side> => new Set(SIDES.filter(([, dx, dy]) => other(x + dx, y + dy)).map(([s]) => s));
  const open = openAt(c, r);
  const diags: Corner[] = [];
  const cut = new Set<Side>();
  if (open.size === 2) {
    for (const [name, a, b] of CORNERS) {
      if (!open.has(a) || !open.has(b)) continue;
      diags.push(name);
      cut.add(a).add(b);
    }
  }
  const corners: Corner[] = [];
  for (const [name, a, b, dx, dy] of CORNERS) {
    if (open.has(a) || open.has(b) || !other(c + dx, r + dy)) continue;
    // On a slanted bank the neighbours are cut right up to this corner: nothing sticks out there.
    const cutAt = (x: number, y: number): boolean => {
      const o = openAt(x, y);
      return !other(x, y) && o.size === 2 && o.has(a) && o.has(b);
    };
    if (!cutAt(c + dx, r) && !cutAt(c, r + dy)) corners.push(name);
  }
  return { edges: [...open].filter((s) => !cut.has(s)), diags, corners };
}

/** True inside a team's walled base room (stone slabs instead of the lane path). */
export function inBase(map: MapDef, c: number, r: number): boolean {
  const mid = (map.cols * map.tileSize) / 2;
  return (['blue', 'red'] as const).some((team) => {
    const n = map.bases[team].nexus;
    const inward = (v: number, center: number): number => (center < mid ? v - center : center - v) / map.tileSize;
    return Math.max(inward((c + 0.5) * map.tileSize, n.x), inward((r + 0.5) * map.tileSize, n.y)) <= 6.1;
  });
}

/**
 * Trees on the cliffs: `c` is the right one of the two tiles under the crown, `r` the wall row they grow on.
 * Only where the crown hides nothing but wall (two tiles wide, three deep).
 */
export function findTrees(map: MapDef): { c: number; r: number }[] {
  const out: { c: number; r: number }[] = [];
  for (let r = 2; r < map.rows; r++) {
    for (let c = 1; c < map.cols; c++) {
      let wall = true;
      for (let y = r - 2; y <= r && wall; y++) for (const x of [c - 1, c]) wall = wall && tileAt(map, x, y) === '#';
      if (!wall || hash(c, r, 70) % 100 >= 60) continue;
      if (out.some((t) => Math.abs(t.c - c) < 2 && Math.abs(t.r - r) < 3)) continue;
      out.push({ c, r });
    }
  }
  return out;
}
