import Phaser from 'phaser';
import type { MapDef } from '@rift/shared';
import { TEAM_COLOR, TILE_COLORS } from './colors';

/** Pixels per tile on the backing canvas; scaled up with nearest filtering (pixel art look, small memory). */
const PX = 4;

/** Draws the whole MapDef into one canvas texture shown as a single scaled image. */
export function drawMap(scene: Phaser.Scene, map: MapDef): Phaser.GameObjects.Image {
  const key = `map-${map.id}`;
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const tex = scene.textures.createCanvas(key, map.cols * PX, map.rows * PX);
  if (!tex) throw new Error('Cannot create map canvas');
  const ctx = tex.getContext();
  for (let r = 0; r < map.rows; r++) {
    const row = map.tiles[r] ?? '';
    for (let c = 0; c < map.cols; c++) {
      const colors = TILE_COLORS[row[c] ?? '#'] ?? TILE_COLORS['#']!;
      ctx.fillStyle = colors[(r + c) & 1]!;
      ctx.fillRect(c * PX, r * PX, PX, PX);
    }
  }
  // Base floor tint (fountain area) so bases read as different from lanes.
  for (const team of ['blue', 'red'] as const) {
    const f = map.bases[team].fountain;
    ctx.fillStyle = '#' + TEAM_COLOR[team].toString(16).padStart(6, '0');
    ctx.globalAlpha = 0.25;
    const rad = 4 * PX;
    ctx.fillRect((f.x / map.tileSize) * PX - rad, (f.y / map.tileSize) * PX - rad, rad * 2, rad * 2);
    ctx.globalAlpha = 1;
  }
  tex.refresh();
  const img = scene.add.image(0, 0, key).setOrigin(0, 0).setDepth(0);
  img.setScale(map.tileSize / PX);
  return img;
}
