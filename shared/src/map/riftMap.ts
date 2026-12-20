import { TILE, MAP_COLS, MAP_ROWS } from '../constants';
import type { Team, Vec2 } from '../types/common';
import type { BaseDef, CampPlacement, LaneDef, LaneId, MapDef, TowerPlacement } from '../types/map';

/**
 * Rift map generator.
 *
 * Layout (80x80 tiles, 1 tile = 48px). Blue base is the bottom-left corner, red base the top-right.
 * Three lanes: top (up the left edge, then along the top edge), bot (along the bottom edge, then up the
 * right edge) and mid (the diagonal c + r = 79 from base to base). A neutral river (the diagonal c = r,
 * top-left corner -> bottom-right corner) joins the two lane corners through the centre; it touches
 * neither base and carries no minions.
 *
 * Symmetry: the map is reflected across the main diagonal c = r. Tile (c, r) <-> (r, c), world (x, y)
 * <-> (y, x). This turns blue into red and keeps every lane id (top stays top). The generator also
 * applies the second diagonal reflection (c, r) <-> (79 - r, 79 - c) (swaps top and bot lane, keeps each
 * base), so the whole tile grid is invariant under both: top and bot lane are exact twins.
 *
 * Boss: one boss only, so it sits on the river axis but off the centre, at (28.5, 28.5) (top-left half).
 * Its centre is 15.6 tiles (747 px) from the mid-lane centre line, outside JUNGLE_LEASH_RANGE (700), so a
 * fight at the boss never drags minions or pulls the boss onto mid. The bottom-right twin chamber
 * (51.5, 51.5) is the same room without a boss: a rotation / ambush spot on the bot side.
 *
 * Authoring units for points are TILES (floats), converted to px at the end.
 */

const COLS = MAP_COLS;
const ROWS = MAP_ROWS;
const N = COLS; // square map
if (COLS !== ROWS) throw new Error('rift map must be square');
const LAST = N - 1; // 79

/** Reflect a world point (px) across the main diagonal (blue <-> red). */
export function mirrorPoint(p: Vec2): Vec2 {
  return { x: p.y, y: p.x };
}

/** Reflect a tile coordinate across the main diagonal (blue <-> red). */
export function mirrorTile(col: number, row: number): [number, number] {
  return [row, col];
}

/** Reflect a world point (px) across the second diagonal (top lane <-> bot lane, keeps both bases). */
export function flipPoint(p: Vec2, size = N * TILE): Vec2 {
  return { x: size - p.y, y: size - p.x };
}

/** Reflect a tile coordinate across the second diagonal. */
export function flipTile(col: number, row: number): [number, number] {
  return [LAST - row, LAST - col];
}

// ---------------------------------------------------------------- tile grid

const grid: string[][] = Array.from({ length: ROWS }, () => Array<string>(COLS).fill('#'));

/** The four images of a tile under the symmetry group {identity, mirror, flip, both}. */
function images(c: number, r: number): Array<[number, number]> {
  const [mc, mr] = mirrorTile(c, r);
  const [fc, fr] = flipTile(c, r);
  const [bc, br] = flipTile(mc, mr);
  return [[c, r], [mc, mr], [fc, fr], [bc, br]];
}

/** Paint an inclusive tile rect and all its symmetric images. skipWalls: keep existing walls. */
function paint(c0: number, r0: number, c1: number, r1: number, ch: string, skipWalls = false): void {
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      for (const [cc, rr] of images(c, r)) {
        if (cc < 0 || rr < 0 || cc >= COLS || rr >= ROWS) continue;
        if (skipWalls && grid[rr]![cc] === '#') continue;
        grid[rr]![cc] = ch;
      }
    }
  }
}

/** Paint every tile satisfying a predicate (the predicate must itself be symmetric). */
function fill(pred: (c: number, r: number) => boolean, ch: string): void {
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (pred(c, r)) grid[r]![c] = ch;
}

const inBlueBase = (c: number, r: number): boolean => c <= 17 && r >= 62;
const inRedBase = (c: number, r: number): boolean => c >= 62 && r <= 17;

// Layer 1: jungle interior (inside the 2-thick lane walls, minus the base blocks).
fill((c, r) => c >= 11 && c <= 68 && r >= 11 && r <= 68 && !inBlueBase(c, r) && !inRedBase(c, r), ',');

// Layer 2: base rooms (15x15 interior in the corners; walls 2 thick are the default wall).
paint(1, 64, 15, 78, '.');

// Layer 3: lanes, 6 wide. Left arm (c 3-8) is the top lane's blue half; images give the top arm,
// the bottom arm (rows 71-76) and the right arm (cols 71-76). The arms end inside the base mouths.
paint(3, 3, 8, 63, '.');

// Layer 4: mid lane, a diagonal band |c + r - 79| <= 4 (about 6.4 tiles across), clipped to the interior.
// Its ends open the corner of each base wall.
fill((c, r) => Math.abs(c + r - LAST) <= 4 && c >= 10 && c <= 69 && r >= 10 && r <= 69, '.');

// Layer 5: neutral river, a diagonal band |c - r| <= 3 (about 5 tiles across). It cuts through the lane
// walls at the two lane corners (top-left and bottom-right) and never reaches a base.
fill((c, r) => Math.abs(c - r) <= 3 && c >= 9 && c <= 70 && r >= 9 && r <= 70, '~');

// Layer 6: jungle entrances through the 2-thick lane walls: 3 per side, 4 tiles wide, on the left wall
// (images give the other three sides). Each opens into a different part of the jungle.
paint(9, 20, 10, 23, ',');
paint(9, 32, 10, 35, ',');
paint(9, 46, 10, 49, ',');

// Layer 7: boss chambers. Pit floor (river tiles) ringed by wall, with four mouths: two along the river
// axis and two across it (into the blue and red jungle). Centres (28.5, 28.5) and (51.5, 51.5).
const ARENA_CENTERS: ReadonlyArray<readonly [number, number]> = [[28.5, 28.5], [51.5, 51.5]];
const PIT_R = 5.2;
const RING_R = 7.2;
const MOUTH_HALF = 2.7;
for (let r = 0; r < ROWS; r++) {
  for (let c = 0; c < COLS; c++) {
    for (const [cx, cy] of ARENA_CENTERS) {
      const dx = c + 0.5 - cx;
      const dy = r + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (d < PIT_R) {
        grid[r]![c] = '~';
      } else if (d < RING_R) {
        const u = (dx + dy) / Math.SQRT2;
        const v = (dx - dy) / Math.SQRT2;
        if (Math.abs(u) >= MOUTH_HALF && Math.abs(v) >= MOUTH_HALF) grid[r]![c] = '#';
      }
    }
  }
}

// Layer 8: jungle rocks (juke paths). Blue-west quadrant authored; images fill the other three.
const ROCKS: ReadonlyArray<readonly [number, number, number, number]> = [
  [13, 39, 14, 41],
  [19, 34, 20, 36],
  [24, 45, 25, 46],
  [32, 39, 33, 40], // plaza pillar
  [12, 52, 13, 54],
  [17, 22, 18, 23],
];
for (const [c0, r0, c1, r1] of ROCKS) paint(c0, r0, c1, r1, '#');

// Layer 9: bushes. Never over walls, except the outer-edge strips behind the lanes.
const BUSHES: ReadonlyArray<readonly [number, number, number, number]> = [
  [7, 19, 8, 24], // lane side of entrance 1
  [11, 31, 12, 36], // jungle side of entrance 2
  [7, 45, 8, 50], // lane side of entrance 3 (beside the inner tower)
  [16, 48, 17, 50], // near the blue buff
  [18, 25, 19, 26], // near normal camp a
  [30, 42, 31, 43], // near normal camp b
  [15, 15, 16, 18], // inside the river
  [21, 21, 22, 22], // boss chamber, north-west mouth (river)
  [22, 34, 23, 35], // boss chamber, south-west mouth (blue jungle; its image is the north mouth)
  [35, 35, 36, 36], // boss chamber, south-east mouth (river, plaza side)
  [30, 45, 31, 46], // mid lane edge, jungle side of the plaza
];
for (const [c0, r0, c1, r1] of BUSHES) paint(c0, r0, c1, r1, '"', true);
// Outer side of the lanes (cols 1-2 behind the left arm; images: top, bottom, right edges).
paint(1, 30, 2, 40, '"');
paint(1, 52, 2, 58, '"');

export const RIFT_TILES: readonly string[] = grid.map((row) => row.join(''));

// ---------------------------------------------------------------- points (blue authored)

const px = (x: number, y: number): Vec2 => ({ x: x * TILE, y: y * TILE });
const mirror = (p: Vec2): Vec2 => mirrorPoint(p);

const blueBase: BaseDef = {
  nexus: px(9.5, 70.5),
  fountain: px(4.5, 75.5),
  heroSpawns: [px(6.5, 75.5), px(4.5, 73.5), px(6.5, 73.5), px(8.5, 75.5), px(4.5, 71.5)],
  minionSpawn: { top: px(5.5, 64.5), mid: px(13.5, 66.5), bot: px(15.5, 74.5) },
};

const redBase: BaseDef = {
  nexus: mirror(blueBase.nexus),
  fountain: mirror(blueBase.fountain),
  heroSpawns: blueBase.heroSpawns.map(mirror),
  minionSpawn: {
    top: mirror(blueBase.minionSpawn.top),
    mid: mirror(blueBase.minionSpawn.mid),
    bot: mirror(blueBase.minionSpawn.bot),
  },
};

/** Blue minion paths (own spawn -> enemy nexus). Red paths are their mirror images, same lane id. */
const blueLanes: Record<LaneId, Vec2[]> = {
  top: [px(5.5, 64.5), px(5.5, 50.5), px(5.5, 30.5), px(5.5, 5.5), px(30.5, 5.5), px(55.5, 5.5), px(66.5, 6.5), px(70.5, 9.5)],
  mid: [px(13.5, 66.5), px(22.5, 57.5), px(30.5, 49.5), px(39.5, 40.5), px(49.5, 30.5), px(57.5, 22.5), px(66.5, 13.5), px(70.5, 9.5)],
  bot: [px(15.5, 74.5), px(30.5, 73.5), px(55.5, 73.5), px(73.5, 73.5), px(73.5, 55.5), px(73.5, 30.5), px(73.5, 12.5), px(70.5, 9.5)],
};

const lanes: LaneDef[] = (['top', 'mid', 'bot'] as const).map((id) => ({
  id,
  waypoints: {
    blue: blueLanes[id],
    red: blueLanes[id].map(mirror),
  } satisfies Record<Team, Vec2[]>,
}));

const blueTowerSpec: ReadonlyArray<{ lane: LaneId | 'base'; tier: TowerPlacement['tier']; at: Vec2 }> = [
  { lane: 'top', tier: 'outer', at: px(5.5, 30.5) },
  { lane: 'top', tier: 'inner', at: px(5.5, 48.5) },
  { lane: 'mid', tier: 'outer', at: px(27.5, 52.5) },
  { lane: 'mid', tier: 'inner', at: px(19.5, 60.5) },
  // bot = second-diagonal image of top
  { lane: 'bot', tier: 'outer', at: flipPoint(px(5.5, 30.5)) },
  { lane: 'bot', tier: 'inner', at: flipPoint(px(5.5, 48.5)) },
  { lane: 'base', tier: 'nexus', at: px(12.5, 67.5) },
];

const towers: TowerPlacement[] = [];
for (const t of blueTowerSpec) {
  towers.push({ id: `blue-${t.lane}-${t.tier}`, team: 'blue', lane: t.lane, tier: t.tier, pos: t.at });
  towers.push({ id: `red-${t.lane}-${t.tier}`, team: 'red', lane: t.lane, tier: t.tier, pos: mirror(t.at) });
}

/**
 * Camp def ids equal JungleCampDef.kind (shared/src/jungle). Blue half = west quadrant (top-lane side:
 * blue buff + normals a, b) and south quadrant (bot-lane side: red buff + normals c, d; the second-diagonal
 * image of the west quadrant). Ids end in -w (blue half) / -e (red half, mirror image).
 */
const west = { buff: px(19.5, 45.5), a: px(15.5, 28.5), b: px(27.5, 40.5) };
const blueCampSpec: ReadonlyArray<{ id: string; def: string; at: Vec2 }> = [
  { id: 'camp-blue-buff', def: 'blueBuff', at: west.buff },
  { id: 'camp-normal-a', def: 'normal', at: west.a },
  { id: 'camp-normal-b', def: 'normal', at: west.b },
  { id: 'camp-red-buff', def: 'redBuff', at: flipPoint(west.buff) },
  { id: 'camp-normal-c', def: 'normal', at: flipPoint(west.a) },
  { id: 'camp-normal-d', def: 'normal', at: flipPoint(west.b) },
];

const camps: CampPlacement[] = [];
for (const c of blueCampSpec) {
  camps.push({ id: `${c.id}-w`, campDefId: c.def, pos: c.at });
  camps.push({ id: `${c.id}-e`, campDefId: c.def, pos: mirror(c.at) });
}
camps.push({ id: 'camp-boss', campDefId: 'boss', pos: px(28.5, 28.5) });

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
