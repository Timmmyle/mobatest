import { TILE, MAP_COLS, MAP_ROWS } from '../constants';
import type { Team, Vec2 } from '../types/common';
import type { BaseDef, CampPlacement, LaneDef, LaneId, MapDef, TowerPlacement } from '../types/map';

/**
 * Rift map generator.
 *
 * Layout (90x60 tiles, 1 tile = 48px). Everything is authored for the BLUE side
 * (bottom-left) and RED (top-right) is produced by point reflection through the map
 * center: tile (c, r) -> (cols-1-c, rows-1-r), world point (x, y) -> (W-x, H-y).
 * Point reflection swaps the two lanes: red's 'top' lane is the mirror of blue's 'bot' lane.
 *
 * Authoring units for points are TILES (floats), converted to px at the end.
 */

const COLS = MAP_COLS;
const ROWS = MAP_ROWS;

/** Reflect a world point (px) through the map center. */
export function mirrorPoint(p: Vec2, cols = COLS, rows = ROWS, tileSize = TILE): Vec2 {
  return { x: cols * tileSize - p.x, y: rows * tileSize - p.y };
}

/** Reflect a tile coordinate through the map center. */
export function mirrorTile(col: number, row: number, cols = COLS, rows = ROWS): [number, number] {
  return [cols - 1 - col, rows - 1 - row];
}

// ---------------------------------------------------------------- tile grid

const grid: string[][] = Array.from({ length: ROWS }, () => Array<string>(COLS).fill('#'));

/** Paint an inclusive tile rect and its point-reflected twin in the same layer. */
function paint(c0: number, r0: number, c1: number, r1: number, ch: string, skipWalls = false): void {
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const [mc, mr] = mirrorTile(c, r);
      for (const [cc, rr] of [[c, r], [mc, mr]] as const) {
        if (cc < 0 || rr < 0 || cc >= COLS || rr >= ROWS) continue;
        if (skipWalls && grid[rr]![cc] === '#') continue;
        grid[rr]![cc] = ch;
      }
    }
  }
}

// Layer 1: jungle interior.
paint(11, 12, 78, 47, ',');

// Layer 2: lanes (6 tiles wide). Top lane = left column + top row; its twin is the bot lane.
paint(3, 4, 8, 43, '.'); // top lane, vertical arm (cols 3-8)
paint(3, 4, 76, 9, '.'); // top lane, horizontal arm (rows 4-9)

// Layer 3: bases (rooms of 16x16 in the corners) and their walls against the jungle.
paint(1, 43, 16, 58, '.');
paint(9, 41, 18, 42, '#'); // north wall of the blue base (lane mouth cols 3-8 stays open)
paint(17, 43, 18, 49, '#'); // east wall of the blue base (lane mouth rows 50-55 stays open)

// Layer 4: jungle entrances through the 2-thick lane walls (3 per side, 4 tiles wide).
paint(9, 22, 10, 25, ','); // E1: top-lane vertical wall
paint(28, 10, 31, 11, ','); // E2: top-lane horizontal wall
paint(24, 48, 27, 49, ','); // E3: bot-lane horizontal wall

// Layer 5: boss pit in the center (ring of wall with 4 gaps, river floor inside).
paint(39, 24, 50, 35, '#');
paint(40, 25, 49, 34, '~');
paint(39, 28, 39, 31, '~'); // west gap (twin: east)
paint(43, 24, 46, 24, '~'); // north gap (twin: south)

// Layer 6: jungle rocks (blue half; twins are generated).
const ROCKS: ReadonlyArray<readonly [number, number, number, number]> = [
  [14, 15, 16, 17],
  [24, 15, 27, 17],
  [13, 28, 15, 30],
  [20, 26, 22, 28],
  [30, 20, 33, 22],
  [27, 33, 30, 35],
  [34, 38, 36, 40],
  [35, 15, 37, 18],
  [17, 40, 19, 42],
  [22, 31, 23, 34],
  [32, 27, 34, 29],
];
for (const [c0, r0, c1, r1] of ROCKS) paint(c0, r0, c1, r1, '#');

// Layer 7: bushes beside lanes and in front of jungle entrances (never over walls).
const BUSHES: ReadonlyArray<readonly [number, number, number, number]> = [
  [7, 19, 8, 28], // E1 lane side
  [11, 20, 13, 27], // E1 jungle side
  [26, 8, 33, 9], // E2 lane side
  [26, 12, 33, 14], // E2 jungle side
  [22, 50, 29, 51], // E3 lane side
  [22, 45, 29, 47], // E3 jungle side
  [20, 20, 22, 22], // near blue buff
  [26, 38, 29, 40], // near red buff
  [6, 33, 8, 36], // lane bush near inner tower
  [40, 50, 42, 51], // lane bush mid bot lane
];
for (const [c0, r0, c1, r1] of BUSHES) paint(c0, r0, c1, r1, '"', true);

export const RIFT_TILES: readonly string[] = grid.map((row) => row.join(''));

// ---------------------------------------------------------------- points (blue authored)

const px = (x: number, y: number): Vec2 => ({ x: x * TILE, y: y * TILE });
const swapLane = (l: LaneId): LaneId => (l === 'top' ? 'bot' : 'top');
const mirror = (p: Vec2): Vec2 => mirrorPoint(p);

const blueBase: BaseDef = {
  nexus: px(11, 48),
  fountain: px(4, 56),
  heroSpawns: [px(6, 56), px(4, 54), px(6, 54), px(8, 56), px(4, 52)],
  minionSpawn: { top: px(6, 44), bot: px(15, 53) },
};

const redBase: BaseDef = {
  nexus: mirror(blueBase.nexus),
  fountain: mirror(blueBase.fountain),
  heroSpawns: blueBase.heroSpawns.map(mirror),
  // Mirror swaps lanes: red top mouth = mirror of blue bot mouth.
  minionSpawn: { top: mirror(blueBase.minionSpawn.bot), bot: mirror(blueBase.minionSpawn.top) },
};

/** Blue minion paths (own spawn -> enemy nexus). */
const blueLanes: Record<LaneId, Vec2[]> = {
  top: [px(6, 44), px(6, 28), px(6, 7), px(30, 7), px(57, 7), px(75, 7), px(79, 12)],
  bot: [px(15, 53), px(33, 53), px(60, 53), px(84, 53), px(84, 32), px(84, 16), px(79, 12)],
};

/** Red path on lane L = mirror of blue path on the other lane. */
const lanes: LaneDef[] = (['top', 'bot'] as const).map((id) => ({
  id,
  waypoints: {
    blue: blueLanes[id],
    red: blueLanes[swapLane(id)].map(mirror),
  } satisfies Record<Team, Vec2[]>,
}));

const blueTowerSpec: ReadonlyArray<{ lane: LaneId | 'base'; tier: TowerPlacement['tier']; at: Vec2 }> = [
  { lane: 'top', tier: 'outer', at: px(6, 26) },
  { lane: 'top', tier: 'inner', at: px(6, 36) },
  { lane: 'bot', tier: 'outer', at: px(33, 53) },
  { lane: 'bot', tier: 'inner', at: px(23, 53) },
  { lane: 'base', tier: 'nexus', at: px(14, 45) },
];

const towers: TowerPlacement[] = [];
for (const t of blueTowerSpec) {
  towers.push({ id: `blue-${t.lane}-${t.tier}`, team: 'blue', lane: t.lane, tier: t.tier, pos: t.at });
  const lane = t.lane === 'base' ? 'base' : swapLane(t.lane);
  towers.push({ id: `red-${lane}-${t.tier}`, team: 'red', lane, tier: t.tier, pos: mirror(t.at) });
}

/**
 * Camp def ids: placeholders equal to JungleCampDef.kind. Content agent may rename; engine should
 * look up by id from shared/src/jungle.ts (see report: "Đề nghị đổi hợp đồng").
 */
const blueCampSpec: ReadonlyArray<{ id: string; def: string; at: Vec2 }> = [
  { id: 'camp-blue-buff', def: 'blueBuff', at: px(19.5, 19.5) },
  { id: 'camp-red-buff', def: 'redBuff', at: px(25.5, 41.5) },
  { id: 'camp-normal-a', def: 'normal', at: px(15.5, 34.5) },
  { id: 'camp-normal-b', def: 'normal', at: px(34.5, 22.5) },
];

const camps: CampPlacement[] = [];
for (const c of blueCampSpec) {
  camps.push({ id: `${c.id}-w`, campDefId: c.def, pos: c.at });
  camps.push({ id: `${c.id}-e`, campDefId: c.def, pos: mirror(c.at) });
}
camps.push({ id: 'camp-boss', campDefId: 'boss', pos: px(45, 30) });

export const RIFT_MAP: MapDef = {
  id: 'rift',
  tileSize: TILE,
  cols: COLS,
  rows: ROWS,
  tiles: RIFT_TILES,
  bases: { blue: blueBase, red: redBase },
  lanes,
  towers,
  camps,
};

// ---------------------------------------------------------------- helpers

/** Collision grid: 1 = walkable, 0 = blocked. Index = row * cols + col. */
export function buildCollision(map: MapDef): Uint8Array {
  const out = new Uint8Array(map.cols * map.rows);
  for (let r = 0; r < map.rows; r++) {
    const row = map.tiles[r]!;
    for (let c = 0; c < map.cols; c++) out[r * map.cols + c] = row[c] === '#' ? 0 : 1;
  }
  return out;
}

/** Precomputed collision grid of RIFT_MAP. */
export const RIFT_COLLISION: Uint8Array = buildCollision(RIFT_MAP);

/** True if world point (px) is on a walkable tile of the map. */
export function isWalkableAt(map: MapDef, x: number, y: number): boolean {
  const c = Math.floor(x / map.tileSize);
  const r = Math.floor(y / map.tileSize);
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return false;
  return map.tiles[r]![c] !== '#';
}

/** True if world point (px) is inside a bush tile. */
export function isBushAt(map: MapDef, x: number, y: number): boolean {
  const c = Math.floor(x / map.tileSize);
  const r = Math.floor(y / map.tileSize);
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return false;
  return map.tiles[r]![c] === '"';
}
