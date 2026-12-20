import Phaser from 'phaser';
import type { MapDef } from '@rift/shared';
import { TILE_COLORS } from './colors';
import { DEPTH_FLOOR, tallDepth } from './depth';

/** Canvas px per tile (16x16 art), shown x3 -> 1 tile = 48 world px. */
const PX = 16;
/** Wall height in tiles. */
const WALL_H = 1;

function hash(c: number, r: number, k: number): number {
  let h = (c * 374761393 + r * 668265263 + k * 2147483647) >>> 0;
  h = ((h ^ (h >>> 13)) * 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export interface Rect { x0: number; y0: number; x1: number; y1: number; footY: number }

/** Queries on the drawn map used by entity rendering. */
export class MapView {
  /** Extra occluders (towers, nexus) registered by structures.ts. */
  readonly occluders: Rect[] = [];

  constructor(readonly map: MapDef) {}

  tileAt(x: number, y: number): string {
    const ts = this.map.tileSize;
    const c = Math.floor(x / ts);
    const r = Math.floor(y / ts);
    if (r < 0 || r >= this.map.rows || c < 0 || c >= this.map.cols) return '#';
    return this.map.tiles[r]?.[c] ?? '#';
  }

  inBush(x: number, y: number): boolean {
    return this.tileAt(x, y) === '"';
  }

  /**
   * True if a body standing at (x, footY) with the given height is hidden behind a tall object
   * (wall top/face or structure) that sorts in front of it.
   */
  isOccluded(x: number, footY: number, height: number): boolean {
    const ts = this.map.tileSize;
    const samples = [footY - 6, footY - height * 0.55, footY - height + 3];
    for (const sy of samples) {
      const r0 = Math.floor(sy / ts);
      // Wall whose face covers this screen tile, or whose raised top covers it.
      for (const rr of [r0, r0 + 1]) {
        if (this.tileAt(x, rr * ts + 1) === '#' && (rr + 1) * ts > footY) return true;
      }
    }
    for (const o of this.occluders) {
      if (o.footY > footY && x > o.x0 && x < o.x1 && footY - height < o.y1 && footY > o.y0) return true;
    }
    return false;
  }
}

const tileAt = (map: MapDef, c: number, r: number): string => map.tiles[r]?.[c] ?? '#';

/** River tile: deep centre, lighter shallows, foam on the banks and diagonal ripples so it reads as flowing water. */
function drawRiver(ctx: CanvasRenderingContext2D, map: MapDef, c: number, r: number, x: number, y: number): void {
  const w = (dc: number, dr: number): boolean => tileAt(map, c + dc, r + dr) === '~';
  const n = w(0, -1);
  const s = w(0, 1);
  const e = w(1, 0);
  const wst = w(-1, 0);
  const deep = n && s && e && wst && w(-1, -1) && w(1, -1) && w(-1, 1) && w(1, 1);
  if (deep) {
    ctx.fillStyle = 'rgba(10,30,80,0.28)';
    ctx.fillRect(x, y, PX, PX);
  }
  // Flow ripples: short dashes slanted down-right (river runs top-left -> bottom-right).
  const h = hash(c, r, 3);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  const ry = y + 3 + (h % 9);
  const rx = x + ((h >>> 5) % 8);
  ctx.fillRect(rx, ry, 4, 1);
  ctx.fillRect(rx + 4, ry + 1, 3, 1);
  ctx.fillStyle = 'rgba(190,225,255,0.18)';
  ctx.fillRect(x + ((h >>> 9) % 10), y + ((h >>> 13) % 12), 3, 1);
  // Bank foam / wet sand strip on every side that borders land (not wall: the wall shadow handles that).
  const bank = (dc: number, dr: number): boolean => {
    const t = tileAt(map, c + dc, r + dr);
    return t !== '~' && t !== '#';
  };
  ctx.fillStyle = 'rgba(235,248,255,0.7)';
  if (bank(0, -1)) ctx.fillRect(x, y, PX, 2);
  if (bank(0, 1)) ctx.fillRect(x, y + PX - 2, PX, 2);
  if (bank(-1, 0)) ctx.fillRect(x, y, 2, PX);
  if (bank(1, 0)) ctx.fillRect(x + PX - 2, y, 2, PX);
  ctx.fillStyle = 'rgba(30,60,110,0.35)';
  if (bank(0, 1)) ctx.fillRect(x, y + PX - 4, PX, 2);
  if (bank(1, 0)) ctx.fillRect(x + PX - 4, y, 2, PX);
}

/** Lane tile: flagstone paving (mortar grid, offset every other row) with darker edges against the jungle. */
function drawLane(ctx: CanvasRenderingContext2D, map: MapDef, c: number, r: number, x: number, y: number): void {
  ctx.fillStyle = 'rgba(70,52,28,0.22)';
  ctx.fillRect(x, y + 7, PX, 1);
  ctx.fillRect(x, y + 15, PX, 1);
  const off = (r & 1) * 8;
  ctx.fillRect(x + off + 3, y, 1, 7);
  ctx.fillRect(x + ((off + 8) & 15) + 3, y + 8, 1, 7);
  ctx.fillStyle = 'rgba(255,240,200,0.10)';
  ctx.fillRect(x + off + 4, y + 1, 5, 1);
  const grass = (dc: number, dr: number): boolean => tileAt(map, c + dc, r + dr) === ',';
  ctx.fillStyle = 'rgba(40,70,30,0.35)';
  if (grass(0, -1)) ctx.fillRect(x, y, PX, 2);
  if (grass(0, 1)) ctx.fillRect(x, y + PX - 2, PX, 2);
  if (grass(-1, 0)) ctx.fillRect(x, y, 2, PX);
  if (grass(1, 0)) ctx.fillRect(x + PX - 2, y, 2, PX);
}

function drawGround(ctx: CanvasRenderingContext2D, map: MapDef): void {
  const wall = (c: number, r: number) => (map.tiles[r]?.[c] ?? '#') === '#';
  for (let r = 0; r < map.rows; r++) {
    const row = map.tiles[r] ?? '';
    for (let c = 0; c < map.cols; c++) {
      const ch = row[c] ?? '#';
      const colors = TILE_COLORS[ch] ?? TILE_COLORS['#']!;
      const x = c * PX;
      const y = r * PX;
      ctx.fillStyle = colors[(r + c) & 1]!;
      ctx.fillRect(x, y, PX, PX);
      if (ch === '#') continue;
      // Speckles: deterministic pixel noise so the floor is not a flat checker.
      const n = ch === '.' ? 5 : 4;
      for (let i = 0; i < n; i++) {
        const h = hash(c, r, i);
        ctx.fillStyle = h & 0x10000 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.10)';
        ctx.fillRect(x + (h % 15), y + ((h >>> 8) % 15), 1 + (h & 1), 1);
      }
      if (ch === '.') {
        drawLane(ctx, map, c, r, x, y);
      } else if (ch === ',') {
        for (let i = 0; i < 2; i++) {
          const h = hash(c, r, 9 + i);
          const tx = x + 2 + (h % 12);
          const ty = y + 3 + ((h >>> 6) % 10);
          ctx.fillStyle = '#2f6a2d';
          ctx.fillRect(tx, ty, 1, 2);
          ctx.fillRect(tx + 2, ty + 1, 1, 1);
        }
      } else if (ch === '~') {
        drawRiver(ctx, map, c, r, x, y);
      } else if (ch === '"') {
        ctx.fillStyle = '#17491f';
        ctx.fillRect(x, y, PX, PX);
        ctx.fillStyle = '#2d7a37';
        for (let i = 0; i < 4; i++) {
          const h = hash(c, r, 20 + i);
          ctx.fillRect(x + (h % 13), y + ((h >>> 7) % 13), 3, 2);
        }
      }
      // Wall shadow cast onto the floor right south of the wall.
      if (wall(c, r - 1)) {
        ctx.fillStyle = 'rgba(0,0,0,0.30)';
        ctx.fillRect(x, y, PX, 5);
        ctx.fillStyle = 'rgba(0,0,0,0.14)';
        ctx.fillRect(x, y + 5, PX, 3);
      }
    }
  }
  // Fountain pad (team tinted) so bases read differently from lanes.
  for (const team of ['blue', 'red'] as const) {
    const f = map.bases[team].fountain;
    ctx.fillStyle = team === 'blue' ? 'rgba(59,130,246,0.28)' : 'rgba(239,68,68,0.28)';
    const cx = (f.x / map.tileSize) * PX;
    const cy = (f.y / map.tileSize) * PX;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 4 * PX, 4 * PX, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Keep walls out of the pad tint.
  ctx.fillStyle = TILE_COLORS['#']![0];
  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) if (wall(c, r)) ctx.fillRect(c * PX, r * PX, PX, PX);
  }
}

/** Draws wall top, wall face and bush clumps of one tile row into the row canvas (2 tiles tall). */
function drawRow(ctx: CanvasRenderingContext2D, map: MapDef, r: number): boolean {
  const wall = (c: number, rr: number) => (map.tiles[rr]?.[c] ?? '#') === '#';
  const row = map.tiles[r] ?? '';
  let any = false;
  for (let c = 0; c < map.cols; c++) {
    const ch = row[c] ?? '#';
    const x = c * PX;
    if (ch === '#') {
      any = true;
      // Raised top face (screen tile r-1).
      ctx.fillStyle = (r + c) & 1 ? '#565667' : '#4e4e5f';
      ctx.fillRect(x, 0, PX, PX);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      for (let i = 0; i < 3; i++) {
        const h = hash(c, r, 40 + i);
        ctx.fillRect(x + (h % 12), (h >>> 8) % 14, 3, 1);
      }
      if (!wall(c, r - 1)) {
        ctx.fillStyle = '#8b8ba3';
        ctx.fillRect(x, 0, PX, 1);
      }
      if (!wall(c - 1, r)) { ctx.fillStyle = '#74748c'; ctx.fillRect(x, 0, 1, PX); }
      if (!wall(c + 1, r)) { ctx.fillStyle = '#3c3c4a'; ctx.fillRect(x + PX - 1, 0, 1, PX); }
      // Front face (screen tile r) when the tile south is walkable.
      if (!wall(c, r + 1)) {
        ctx.fillStyle = '#2d2d3a';
        ctx.fillRect(x, PX, PX, PX * WALL_H);
        ctx.fillStyle = '#242430';
        for (let k = 0; k < 4; k++) ctx.fillRect(x, PX + k * 4 + 3, PX, 1);
        ctx.fillStyle = '#34344a';
        for (let k = 0; k < 4; k++) {
          const off = (k + c) & 1 ? 0 : 8;
          ctx.fillRect(x + off + 4, PX + k * 4, 1, 3);
        }
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x, PX + PX - 4, PX, 4);
        ctx.fillStyle = '#6b6b82';
        ctx.fillRect(x, PX, PX, 1);
      }
    } else if (ch === '"') {
      any = true;
      // Leaf clumps rising a little above the floor along the tile's south edge.
      ctx.fillStyle = '#2f8a3a';
      for (let i = 0; i < 3; i++) {
        const h = hash(c, r, 60 + i);
        const bx = x + 1 + i * 5 + (h & 1);
        ctx.fillRect(bx, PX * 2 - 6 - (h >>> 4) % 3, 4, 6);
        ctx.fillStyle = '#44b050';
        ctx.fillRect(bx + 1, PX * 2 - 6 - (h >>> 4) % 3, 2, 1);
        ctx.fillStyle = '#2f8a3a';
      }
    }
  }
  return any;
}

/** Draws the ground layer and the per-row tall layer (walls, bushes). Returns map queries. */
export function drawMap(scene: Phaser.Scene, map: MapDef): MapView {
  const view = new MapView(map);
  const scale = map.tileSize / PX;

  const key = `map-${map.id}`;
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const tex = scene.textures.createCanvas(key, map.cols * PX, map.rows * PX);
  if (!tex) throw new Error('Cannot create map canvas');
  drawGround(tex.getContext(), map);
  tex.refresh();
  scene.add.image(0, 0, key).setOrigin(0, 0).setDepth(DEPTH_FLOOR).setScale(scale);

  for (let r = 0; r < map.rows; r++) {
    const rk = `map-${map.id}-row${r}`;
    if (scene.textures.exists(rk)) scene.textures.remove(rk);
    const rt = scene.textures.createCanvas(rk, map.cols * PX, PX * 2);
    if (!rt) continue;
    if (!drawRow(rt.getContext(), map, r)) {
      rt.destroy();
      continue;
    }
    rt.refresh();
    // Row image covers screen tiles r-1 (raised top) and r (face); foot = bottom of tile r.
    scene.add
      .image(0, (r - WALL_H) * map.tileSize, rk)
      .setOrigin(0, 0)
      .setScale(scale)
      .setDepth(tallDepth((r + 1) * map.tileSize) - 0.01);
  }
  return view;
}
