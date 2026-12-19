import Phaser from 'phaser';
import { shade } from './colors';

export interface BoxSpec {
  /** Footprint width / depth (world px) and height (px above the ground). */
  w: number;
  d: number;
  h: number;
}

export const TOWER: BoxSpec = { w: 40, d: 40, h: 96 };
export const NEXUS: BoxSpec = { w: 144, d: 144, h: 96 };

export function specOf(kind: 'tower' | 'nexus'): BoxSpec {
  return kind === 'nexus' ? NEXUS : TOWER;
}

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

/** Collapsed structure: grey rubble heap with a few team-colored shards. Deterministic layout. */
function drawRubble(g: Phaser.GameObjects.Graphics, spec: BoxSpec, team: number): void {
  const { w, d } = spec;
  const n = Math.round(w / 8);
  g.fillStyle(0x1f2937, 0.55);
  g.fillEllipse(0, -d / 2, w * 1.05, d * 0.9);
  for (let i = 0; i < n; i++) {
    const k = (i * 2654435761) >>> 0;
    const bw = 8 + (k % 14);
    const bh = 6 + ((k >>> 5) % 12);
    const bx = ((k >>> 9) % Math.round(w * 0.9)) - w * 0.45 - bw / 2;
    const by = -((k >>> 15) % Math.round(d * 0.8)) - bh;
    g.fillStyle(i % 5 === 0 ? shade(team, 0.5) : shade(0x6b7280, 0.7 + ((k >>> 3) % 4) * 0.12), 1);
    g.fillRect(bx, by, bw, bh);
    g.lineStyle(1, 0x000000, 0.7);
    g.strokeRect(bx, by, bw, bh);
  }
  // Broken stub.
  g.fillStyle(0x4b5563, 1);
  g.fillRect(-w * 0.2, -14, w * 0.4, 14);
  g.lineStyle(2, 0x000000, 0.8);
  g.strokeRect(-w * 0.2, -14, w * 0.4, 14);
}

/**
 * Baked texture of a structure (cached per kind/team/state). The foot is at (ox, oy) in texture px;
 * both the standing and the rubble variant share the same canvas size and origin.
 */
export function structureTexture(
  scene: Phaser.Scene, kind: 'tower' | 'nexus', team: number, dead: boolean,
): { key: string; originX: number; originY: number } {
  const spec = specOf(kind);
  const key = `struct-${kind}-${team}-${dead ? 'dead' : 'live'}`;
  const W = spec.w + 8;
  const H = spec.h + spec.d + 8;
  const ox = spec.w / 2 + 4;
  const oy = spec.h + spec.d + 4;
  if (!scene.textures.exists(key)) {
    const g = scene.make.graphics({}, false);
    g.translateCanvas(ox, oy);
    if (dead) drawRubble(g, spec, team);
    else drawBox(g, spec, team, kind === 'nexus');
    g.generateTexture(key, W, H);
    g.destroy();
  }
  return { key, originX: ox / W, originY: oy / H };
}
