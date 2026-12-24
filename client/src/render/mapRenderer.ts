import Phaser from 'phaser';
import type { MapDef } from '@rift/shared';
import { TILE_COLORS } from './colors';
import { DEPTH_FLOOR, tallDepth } from './depth';
import { envImage, envScale, envTexture } from './envArt';
import { ENV_SCALE } from './envFiles';
import { bordersOf, findTrees, hash, inBase, tileAt } from './mapTiles';

/** Art px per tile, shown x1.5 -> 1 tile = 48 world px. */
const PX = 32;
/** Wall height in tiles. */
const WALL_H = 1;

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

type Ctx = CanvasRenderingContext2D;
type Pics = (file: string) => HTMLImageElement | HTMLCanvasElement | null;

function makeCanvas(w: number, h: number): Ctx {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Cannot create map canvas');
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

/** Edge picture whose grass is replaced by the given ground, with a dark rim where that ground ends. */
function refill(bank: HTMLImageElement, ground: HTMLImageElement, rim: number): HTMLCanvasElement {
  const a = makeCanvas(PX, PX);
  a.drawImage(bank, 0, 0);
  const b = makeCanvas(PX, PX);
  b.drawImage(ground, 0, 0);
  const da = a.getImageData(0, 0, PX, PX);
  const db = b.getImageData(0, 0, PX, PX).data;
  const d = da.data;
  const green: boolean[] = [];
  for (let i = 0; i < d.length; i += 4) green.push(d[i + 3]! > 0 && d[i + 1]! > d[i]! && d[i + 1]! > d[i + 2]!);
  green.forEach((g, n) => {
    if (!g) return;
    const x = n % PX;
    const last = (x > 0 && !green[n - 1]) || (x < PX - 1 && !green[n + 1]) || (n >= PX && !green[n - PX]) || (n + PX < green.length && !green[n + PX]);
    for (let k = 0; k < 3; k++) d[n * 4 + k] = last ? (rim >> (16 - k * 8)) & 255 : db[n * 4 + k]!;
  });
  a.putImageData(da, 0, 0);
  return a.canvas;
}

function pictures(scene: Phaser.Scene): Pics {
  const banks = new Map<string, HTMLCanvasElement | null>();
  return (file) => {
    const lane = file.startsWith('lane:');
    if (!lane && !/^(path|water)_(edge|corner|diag)_/.test(file)) return envImage(scene, file);
    if (!banks.has(file)) {
      const bank = envImage(scene, lane ? file.slice(5) : file);
      const ground = envImage(scene, lane ? 'path_1' : 'grass_1');
      banks.set(file, bank && ground ? refill(bank, ground, lane ? 0x8a744f : 0x35532b) : null);
    }
    return banks.get(file) ?? null;
  };
}

/** Variant 1..n of a tile, the first ones more often than the last (detailed) one. */
const variant = (c: number, r: number, n: number, k: number): number => {
  const h = hash(c, r, k) % 100;
  return h < 12 ? n : 1 + (h % (n - 1));
};

/** Small flat things on the ground, in art px from the top-left of the tile. */
function drawLitter(put: (file: string, x: number, y: number) => void, map: MapDef, c: number, r: number, x: number, y: number): void {
  const ch = tileAt(map, c, r);
  const h = hash(c, r, 90);
  const ox = x + 2 + ((h >>> 8) % 14);
  const oy = y + 4 + ((h >>> 14) % 14);
  const roll = h % 100;
  if (ch === ',') {
    const file = roll < 9 ? 'tuft_1' : roll < 18 ? 'tuft_2' : roll < 22 ? 'flower_white' : roll < 25 ? 'flower_yellow' : roll < 27 ? 'mushroom' : roll < 30 ? 'stone_1' : roll < 32 ? 'stone_2' : '';
    if (file) put(file, ox, oy);
  } else if (ch === '~' && roll < 4) {
    let open = true;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) open = open && tileAt(map, c + dx, r + dy) === '~';
    if (open) put('lily', ox, oy);
  }
}

function drawGround(ctx: Ctx, map: MapDef, pic: Pics): void {
  const wall = (c: number, r: number): boolean => tileAt(map, c, r) === '#';
  const put = (file: string, x: number, y: number): void => {
    const img = pic(file);
    if (img) ctx.drawImage(img, x, y);
  };
  const grassy = (c: number, r: number): boolean => ',"'.includes(tileAt(map, c, r));
  const dry = (c: number, r: number): boolean => ',".'.includes(tileAt(map, c, r));
  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      const x = c * PX;
      const y = r * PX;
      let ch = tileAt(map, c, r);
      // Under a wall the floor in front of it shows through where a corner has broken off.
      if (ch === '#') ch = tileAt(map, c, r + 1) === '.' ? '.' : ',';
      ctx.fillStyle = TILE_COLORS[ch] ?? TILE_COLORS['#']!;
      ctx.fillRect(x, y, PX, PX);
      if (ch === '.') {
        put(inBase(map, c, r) ? `base_${variant(c, r, 2, 1)}` : `path_${variant(c, r, 4, 1)}`, x, y);
        if (wall(c, r)) continue;
        const b = bordersOf(c, r, grassy);
        for (const s of b.edges) put(`path_edge_${s}`, x, y);
        for (const s of b.diags) put(`path_diag_${s}`, x, y);
        for (const s of b.corners) put(`path_corner_${s}`, x, y);
      } else if (ch === '~') {
        put(`water_${variant(c, r, 3, 2)}`, x, y);
        const b = bordersOf(c, r, dry);
        const lane = (dc: number, dr: number): string => (tileAt(map, c + dc, r + dr) === '.' ? 'lane:' : '');
        const dx = (s: string): number => (s.includes('w') ? -1 : s.includes('e') ? 1 : 0);
        const dy = (s: string): number => (s.includes('n') ? -1 : s.includes('s') ? 1 : 0);
        for (const s of b.edges) put(`${lane(dx(s), dy(s))}water_edge_${s}`, x, y);
        for (const s of b.diags) put(`${lane(dx(s), 0) && lane(0, dy(s))}water_diag_${s}`, x, y);
        for (const s of b.corners) put(`${lane(dx(s), dy(s))}water_corner_${s}`, x, y);
      } else {
        put(ch === '"' ? 'bush_floor' : `grass_${variant(c, r, 4, 3)}`, x, y);
      }
      drawLitter(put, map, c, r, x, y);
      // Wall shadow cast onto the floor right south of the wall.
      if (wall(c, r - 1) && !wall(c, r)) {
        ctx.fillStyle = 'rgba(0,0,0,0.30)';
        ctx.fillRect(x, y, PX, 7);
        ctx.fillStyle = 'rgba(0,0,0,0.14)';
        ctx.fillRect(x, y + 7, PX, 5);
      }
    }
  }
  for (const team of ['blue', 'red'] as const) {
    const f = map.bases[team].fountain;
    put(`fountain_${team}`, Math.round((f.x / map.tileSize) * PX) - 96, Math.round((f.y / map.tileSize) * PX) - 96);
  }
}

/** Breaks a stepped piece off a wall corner at (x, y); sx, sy point into the wall. */
function breakOff(ctx: Ctx, x: number, y: number, sx: 1 | -1, sy: 1 | -1, size = 1): void {
  const box = (i: number, j: number, w: number, h: number): [number, number, number, number] => [sx > 0 ? x + i : x - i - w, sy > 0 ? y + j : y - j - h, w, h];
  [13, 10, 9, 5, 3].forEach((len, row) => {
    const w = Math.max(2, Math.round(len * size));
    const h = size < 1 ? 1 : 2;
    ctx.fillStyle = '#1F1A17';
    ctx.fillRect(...box(0, row * h, w + 1, h + 1));
  });
  [13, 10, 9, 5, 3].forEach((len, row) => {
    const h = size < 1 ? 1 : 2;
    ctx.clearRect(...box(0, row * h, Math.max(2, Math.round(len * size)), h));
  });
}

/** Draws the cliffs and bush clumps of one tile row into the row canvas (2 tiles tall: raised top, front face). */
function drawRow(ctx: Ctx, map: MapDef, r: number, pic: Pics): void {
  const wall = (c: number, rr: number): boolean => tileAt(map, c, rr) === '#';
  const put = (file: string, x: number, y: number): void => {
    const img = pic(file);
    if (img) ctx.drawImage(img, x, y);
  };
  // Hedges: three layers per tile, the further back the higher. Only the front of a hedge steps down.
  for (let layer = 2; layer >= 0; layer--) {
    for (let c = 0; c < map.cols; c++) {
      if (tileAt(map, c, r) !== '"') continue;
      const h = hash(c, r, 60 + layer);
      if (tileAt(map, c, r + 1) !== '"') put(`bush_${layer + 1}`, c * PX - 11 + (h % 7), PX * 2 - 44 - layer * 11 + (layer === 2 ? 2 : 0));
      // Deeper inside: two looser rows of mixed clumps, or it would look like fish scales.
      else if (layer > 0) put(`bush_${2 + ((h >>> 4) % 2)}`, c * PX - 14 + (h % 13), PX * 2 - 26 - layer * 16 + ((h >>> 8) % 5));
    }
  }
  for (let c = 0; c < map.cols; c++) {
    if (!wall(c, r)) continue;
    const x = c * PX;
    const n = !wall(c, r - 1);
    const s = r === map.rows - 1 || !wall(c, r + 1);
    const w = !wall(c - 1, r);
    const e = !wall(c + 1, r);
    ctx.clearRect(x, 0, PX, PX * 2);
    const worn = hash(c, r, 43) % 100;
    put(`top_${worn < 8 ? 4 : worn < 13 ? 5 : 1 + (hash(c, r, 40) % 3)}`, x, 0);
    if (s) put(`face_${worn > 88 ? 4 : worn > 80 ? 5 : 1 + (hash(c, r, 41) % 3)}`, x, PX * WALL_H);
    if (n) put('edge_n', x, 0);
    if (s) put('edge_s', x, 0);
    // The side rims run down the front too.
    for (const y of s ? [0, PX * WALL_H] : [0]) {
      if (w) put('edge_w', x, y);
      if (e) put('edge_e', x, y);
    }
    const chance = (k: number): boolean => hash(c, r, k) % 100 < 38;
    if (n && w && chance(44)) breakOff(ctx, x, 0, 1, 1);
    if (n && e && chance(45)) breakOff(ctx, x + PX, 0, -1, 1);
    if (n && !w && !e && hash(c, r, 48) % 100 < 14) {
      breakOff(ctx, x + 14, 0, 1, 1, 0.6);
      breakOff(ctx, x + 14, 0, -1, 1, 0.6);
    }
    if (s && w && chance(46)) {
      breakOff(ctx, x, PX * 2, 1, -1);
      put('rubble', x, PX * 2 - 10);
    }
    if (s && e && chance(47)) {
      breakOff(ctx, x + PX, PX * 2, -1, -1);
      put('rubble', x + PX - 16, PX * 2 - 10);
    }
    // A little life on the wide tops.
    if (!n && !s && !w && !e) {
      const h = hash(c, r, 42);
      const file = h % 100 < 14 ? 'tuft_1' : h % 100 < 26 ? 'tuft_2' : h % 100 < 32 ? 'mushroom' : '';
      if (file) put(file, x + 4 + ((h >>> 8) % 14), 6 + ((h >>> 14) % 12));
    }
  }
}

/** Every different 32x32 picture of the map once, enlarged x3 in one texture, with its border repeated around it. */
class TileAtlas {
  static readonly SIZE = PX * 3;
  static readonly PAD = 2;
  private static readonly STEP = PX * 3 + 4;
  private static readonly COLS = 40;
  private readonly ids = new Map<string, number>();
  private readonly cells: ImageData[] = [];

  /** Cut a canvas into cells; returns their ids by row (-1 = empty). */
  cut(ctx: Ctx, cols: number, rows: number): number[][] {
    const out: number[][] = [];
    for (let r = 0; r < rows; r++) {
      const strip = ctx.getImageData(0, r * PX, cols * PX, PX);
      const px = new Uint32Array(strip.data.buffer);
      const line: number[] = [];
      for (let c = 0; c < cols; c++) {
        let h1 = 2166136261;
        let h2 = 5381;
        let any = 0;
        for (let y = 0; y < PX; y++) {
          for (let i = y * cols * PX + c * PX, end = i + PX; i < end; i++) {
            const v = px[i]!;
            any |= v;
            h1 = Math.imul(h1 ^ v, 16777619);
            h2 = (Math.imul(h2, 33) + v) | 0;
          }
        }
        if (!any) {
          line.push(-1);
          continue;
        }
        const key = `${h1}/${h2}`;
        let id = this.ids.get(key);
        if (id === undefined) {
          id = this.cells.length;
          this.ids.set(key, id);
          this.cells.push(ctx.getImageData(c * PX, r * PX, PX, PX));
        }
        line.push(id);
      }
      out.push(line);
    }
    return out;
  }

  bake(scene: Phaser.Scene, key: string): void {
    const { SIZE, PAD, STEP, COLS } = TileAtlas;
    if (scene.textures.exists(key)) scene.textures.remove(key);
    const tex = scene.textures.createCanvas(key, COLS * STEP, Math.max(1, Math.ceil(this.cells.length / COLS)) * STEP);
    if (!tex) throw new Error('Cannot create map texture');
    const ctx = tex.getContext();
    ctx.imageSmoothingEnabled = false;
    const cell = makeCanvas(PX, PX);
    this.cells.forEach((data, i) => {
      cell.putImageData(data, 0, 0);
      const x = (i % COLS) * STEP;
      const y = Math.floor(i / COLS) * STEP;
      ctx.drawImage(cell.canvas, x, y, STEP, STEP);
      ctx.clearRect(x + PAD, y + PAD, SIZE, SIZE);
      ctx.drawImage(cell.canvas, x + PAD, y + PAD, SIZE, SIZE);
    });
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  }

  layer(scene: Phaser.Scene, key: string, data: number[][], y: number, depth: number, scale: number): void {
    const { SIZE, PAD } = TileAtlas;
    const tm = scene.make.tilemap({ data, tileWidth: SIZE, tileHeight: SIZE });
    const set = tm.addTilesetImage(key, key, SIZE, SIZE, PAD, PAD * 2);
    if (set) tm.createLayer(0, set, 0, y)?.setScale(scale).setDepth(depth);
  }
}

/** Draws the ground layer and the per-row tall layer (cliffs, bushes, trees). Returns map queries. */
export function drawMap(scene: Phaser.Scene, map: MapDef): MapView {
  const ts = map.tileSize;
  const pic = pictures(scene);
  const atlas = new TileAtlas();

  const ground = makeCanvas(map.cols * PX, map.rows * PX);
  drawGround(ground, map, pic);
  const floor = atlas.cut(ground, map.cols, map.rows);
  const strip = makeCanvas(map.cols * PX, PX * 2);
  const rows: number[][][] = [];
  for (let r = 0; r < map.rows; r++) {
    strip.clearRect(0, 0, map.cols * PX, PX * 2);
    drawRow(strip, map, r, pic);
    rows.push(atlas.cut(strip, map.cols, 2));
  }

  const key = `map-${map.id}`;
  atlas.bake(scene, key);
  const scale = ts / TileAtlas.SIZE;
  atlas.layer(scene, key, floor, 0, DEPTH_FLOOR, scale);
  rows.forEach((data, r) => {
    // A row covers screen tiles r-1 (raised top) and r (face); foot = bottom of tile r.
    if (data.some((line) => line.some((id) => id >= 0))) atlas.layer(scene, key, data, (r - WALL_H) * ts, tallDepth((r + 1) * ts) - 0.01, scale);
  });

  const stand = (file: string, x: number, footY: number, depthY: number): void => {
    const tex = envTexture(scene, file);
    if (tex) scene.add.image(x, footY, tex).setOrigin(0.5, 1).setScale(envScale * (ts / (PX * ENV_SCALE))).setDepth(tallDepth(depthY) - 0.005);
  };
  const boss = map.camps.find((k) => k.campDefId === 'boss')?.pos;
  for (const t of findTrees(map)) {
    const x = t.c * ts;
    const y = (t.r - WALL_H) * ts;
    const dead = boss !== undefined && Math.hypot(x - boss.x, y - boss.y) < 10 * ts;
    const h = hash(t.c, t.r, 71) % 5;
    stand(dead ? 'tree_dead' : h < 2 ? 'tree_pine' : h < 4 ? 'tree_1' : 'tree_2', x, y + ts * 0.75, (t.r + 1) * ts);
  }
  // Reeds on the river banks, rift crystals around the boss.
  for (let r = 1; r < map.rows - 1; r++) {
    for (let c = 1; c < map.cols - 1; c++) {
      if (tileAt(map, c, r) !== '~') continue;
      const h = hash(c, r, 80);
      const nearBoss = boss !== undefined && Math.hypot((c + 0.5) * ts - boss.x, (r + 0.5) * ts - boss.y) < 6 * ts;
      const bank = [[0, -1], [0, 1], [-1, 0], [1, 0]].some(([dc, dr]) => (nearBoss ? '#' : ',').includes(tileAt(map, c + dc!, r + dr!)));
      if (bank && h % 100 < (nearBoss ? 45 : 22)) stand(nearBoss ? 'crystal_shard' : 'reed', (c + 0.5) * ts, (r + 0.8) * ts, (r + 0.8) * ts);
    }
  }
  return new MapView(map);
}
