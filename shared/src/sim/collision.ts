/*
 * Pure tile collision shared by the server sim and client prediction.
 * Same code on both sides → client prediction reproduces server movement bit-for-bit
 * (as long as speed and inputs match).
 */
import type { Vec2 } from '../types/common';
import type { MapDef } from '../types/map';

/** Walkability grid built once from MapDef.tiles. Outside the grid counts as wall. */
export interface CollisionGrid {
  cols: number;
  rows: number;
  tileSize: number;
  /** 1 = wall, row-major (index = row * cols + col). */
  blocked: Uint8Array;
}

/** Tile chars that block movement. Everything else in TileChar is walkable. */
const WALL_CHAR = '#';

export function buildCollisionGrid(map: Pick<MapDef, 'cols' | 'rows' | 'tileSize' | 'tiles'>): CollisionGrid {
  const blocked = new Uint8Array(map.cols * map.rows);
  for (let r = 0; r < map.rows; r++) {
    const line = map.tiles[r] ?? '';
    for (let c = 0; c < map.cols; c++) {
      // Missing chars (short row) are treated as walls: safer than holes.
      const ch = line[c];
      blocked[r * map.cols + c] = ch === undefined || ch === WALL_CHAR ? 1 : 0;
    }
  }
  return { cols: map.cols, rows: map.rows, tileSize: map.tileSize, blocked };
}

export function isBlockedTile(grid: CollisionGrid, col: number, row: number): boolean {
  if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) return true;
  return grid.blocked[row * grid.cols + col] === 1;
}

/** Is the world point (px) inside a wall tile (or outside the map)? */
export function isBlockedAt(grid: CollisionGrid, x: number, y: number): boolean {
  return isBlockedTile(grid, Math.floor(x / grid.tileSize), Math.floor(y / grid.tileSize));
}

/** Does a circle overlap any wall tile (or leave the map)? Touching exactly does not count. */
export function circleHitsWall(grid: CollisionGrid, x: number, y: number, radius: number): boolean {
  return deepestPenetration(grid, x, y, radius) !== null;
}

interface Push {
  dx: number;
  dy: number;
}

const EPS = 1e-7;

/**
 * Finds the wall tile overlapping the circle the most and returns the push that resolves it.
 * Resolving the deepest overlap first avoids "seam" jitter where two flat wall tiles meet.
 */
function deepestPenetration(grid: CollisionGrid, x: number, y: number, radius: number): Push | null {
  const ts = grid.tileSize;
  const c0 = Math.floor((x - radius) / ts);
  const c1 = Math.floor((x + radius) / ts);
  const r0 = Math.floor((y - radius) / ts);
  const r1 = Math.floor((y + radius) / ts);
  let best: Push | null = null;
  let bestDepth = EPS;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (!isBlockedTile(grid, c, r)) continue;
      const tx = c * ts;
      const ty = r * ts;
      const px = x < tx ? tx : x > tx + ts ? tx + ts : x;
      const py = y < ty ? ty : y > ty + ts ? ty + ts : y;
      const ddx = x - px;
      const ddy = y - py;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 >= radius * radius) continue;
      let depth: number;
      let push: Push;
      if (d2 > EPS) {
        const d = Math.sqrt(d2);
        depth = radius - d;
        push = { dx: (ddx / d) * depth, dy: (ddy / d) * depth };
      } else {
        // Center inside the tile: leave through the nearest face.
        const left = x - tx;
        const right = tx + ts - x;
        const top = y - ty;
        const bottom = ty + ts - y;
        const m = Math.min(left, right, top, bottom);
        depth = m + radius;
        if (m === left) push = { dx: -depth, dy: 0 };
        else if (m === right) push = { dx: depth, dy: 0 };
        else if (m === top) push = { dx: 0, dy: -depth };
        else push = { dx: 0, dy: depth };
      }
      if (depth > bestDepth) {
        bestDepth = depth;
        best = push;
      }
    }
  }
  return best;
}

/** Pushes a circle out of walls. Returns the resolved position (input not mutated). */
export function resolveCircle(grid: CollisionGrid, x: number, y: number, radius: number): Vec2 {
  for (let i = 0; i < 8; i++) {
    const push = deepestPenetration(grid, x, y, radius);
    if (!push) break;
    x += push.dx;
    y += push.dy;
  }
  return { x, y };
}

/**
 * Moves a circle by (dx, dy) against the wall grid. Slides along walls (push-out is
 * perpendicular to the surface), never tunnels: the path is cut into sub-steps no longer
 * than half the radius / quarter tile, so a wall can't be skipped and a zero-width
 * diagonal gap between two wall tiles can't be crossed.
 */
export function moveCircle(grid: CollisionGrid, from: Vec2, dx: number, dy: number, radius: number): Vec2 {
  const dist = Math.sqrt(dx * dx + dy * dy);
  let x = from.x;
  let y = from.y;
  if (dist <= 0 || !Number.isFinite(dist)) return { x, y };
  const maxStep = Math.max(1, Math.min(radius * 0.5, grid.tileSize * 0.25));
  const n = Math.max(1, Math.ceil(dist / maxStep));
  const sx = dx / n;
  const sy = dy / n;
  for (let i = 0; i < n; i++) {
    const p = resolveCircle(grid, x + sx, y + sy, radius);
    x = p.x;
    y = p.y;
  }
  return { x, y };
}

/**
 * Nearest walkable position for a circle near (x, y): the point itself if free, else a spiral
 * search over tile centers. Used for spawn points and teleports.
 */
export function findFreeSpot(grid: CollisionGrid, x: number, y: number, radius: number): Vec2 {
  if (!circleHitsWall(grid, x, y, radius)) return { x, y };
  const ts = grid.tileSize;
  const c0 = Math.floor(x / ts);
  const r0 = Math.floor(y / ts);
  const maxRing = Math.max(grid.cols, grid.rows);
  for (let ring = 1; ring <= maxRing; ring++) {
    let best: Vec2 | null = null;
    let bestD = Infinity;
    for (let r = r0 - ring; r <= r0 + ring; r++) {
      for (let c = c0 - ring; c <= c0 + ring; c++) {
        if (Math.max(Math.abs(r - r0), Math.abs(c - c0)) !== ring) continue;
        const cx = c * ts + ts / 2;
        const cy = r * ts + ts / 2;
        if (circleHitsWall(grid, cx, cy, radius)) continue;
        const d = (cx - x) ** 2 + (cy - y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { x: cx, y: cy };
        }
      }
    }
    if (best) return best;
  }
  return { x, y };
}
