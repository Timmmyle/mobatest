import Phaser from 'phaser';
import type { MapDef, Team } from '@rift/shared';
import { TEAM_COLOR, shade } from './colors';
import { DEPTH_GROUND, tallDepth } from './depth';
import type { MapView } from './mapRenderer';

interface BoxSpec {
  /** Footprint width / depth (world px) and height (px above the ground). */
  w: number;
  d: number;
  h: number;
}

const TOWER: BoxSpec = { w: 40, d: 40, h: 96 };
const NEXUS: BoxSpec = { w: 144, d: 144, h: 96 };

/** Draws one team-colored box: front face, raised top face, roof mark. Foot (front-bottom edge middle) = (0,0). */
function drawBox(g: Phaser.GameObjects.Graphics, spec: BoxSpec, team: number, nexus: boolean): void {
  const { w, d, h } = spec;
  const x0 = -w / 2;
  // Front face.
  g.fillStyle(shade(team, 0.55), 1);
  g.fillRect(x0, -h, w, h);
  // Brick bands.
  g.fillStyle(shade(team, 0.42), 1);
  for (let y = -h + 12; y < 0; y += 16) g.fillRect(x0, y, w, 2);
  // Team-colored lintel and base.
  g.fillStyle(team, 1);
  g.fillRect(x0, -h, w, 6);
  g.fillStyle(0x2a2a33, 1);
  g.fillRect(x0, -8, w, 8);
  // Top face (shifted up by the height; depth d going away from the viewer).
  g.fillStyle(shade(team, 0.95), 1);
  g.fillRect(x0, -h - d, w, d);
  g.fillStyle(shade(team, 1.25), 1);
  g.fillRect(x0, -h - d, w, 3);
  // Roof crystal / brazier.
  const cx = 0;
  const cy = -h - d / 2;
  g.fillStyle(0xffffff, 0.9);
  g.fillCircle(cx, cy, nexus ? 18 : 7);
  g.fillStyle(team, 1);
  g.fillCircle(cx, cy, nexus ? 11 : 4);
  g.lineStyle(2, 0x000000, 0.8);
  g.strokeRect(x0, -h, w, h);
  g.strokeRect(x0, -h - d, w, d);
  if (nexus) {
    // Doorway on the front face.
    g.fillStyle(0x15151b, 1);
    g.fillRect(-14, -34, 28, 34);
  }
}

/**
 * Static decoration from map data (towers, nexus). No HP yet: real structures arrive in M5.
 * Registers occluder rects in the MapView so the local hero silhouette can show through them.
 */
export function drawStructures(scene: Phaser.Scene, map: MapDef, view: MapView): void {
  const place = (team: Team, x: number, y: number, spec: BoxSpec, nexus: boolean) => {
    const color = TEAM_COLOR[team];
    const footY = y + spec.d / 2;
    const shadow = scene.add.graphics().setPosition(x, footY - spec.d / 2).setDepth(DEPTH_GROUND);
    shadow.fillStyle(0x000000, 0.28);
    shadow.fillEllipse(spec.w * 0.12, spec.d * 0.15, spec.w * 1.25, spec.d * 1.05);
    const key = `struct-${team}-${spec.w}-${nexus ? 'n' : 't'}`;
    const ox = spec.w / 2 + 4;
    const oy = spec.h + spec.d + 4;
    if (!scene.textures.exists(key)) {
      const g = scene.make.graphics({}, false);
      g.translateCanvas(ox, oy);
      drawBox(g, spec, color, nexus);
      g.generateTexture(key, spec.w + 8, spec.h + spec.d + 8);
      g.destroy();
    }
    scene.add.image(x, footY, key).setOrigin(ox / (spec.w + 8), oy / (spec.h + spec.d + 8)).setDepth(tallDepth(footY));
    view.occluders.push({
      x0: x - spec.w / 2,
      x1: x + spec.w / 2,
      y0: footY - spec.d - spec.h,
      y1: footY,
      footY,
    });
  };
  for (const t of map.towers) place(t.team, t.pos.x, t.pos.y, TOWER, false);
  for (const team of ['blue', 'red'] as const) {
    const n = map.bases[team].nexus;
    place(team, n.x, n.y, NEXUS, true);
  }
}
