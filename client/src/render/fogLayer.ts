import Phaser from 'phaser';
import type { MapDef, Team } from '@rift/shared';
import type { Snapshot } from '../net';
import { visionSources } from './fogLogic';

/** One fog texel = 8 world px: the texture is tiny and stretched with linear filtering (soft edges). */
const CELL = 8;
const UPDATE_MS = 66;
const FOG_COLOR = 0x050914;
const FOG_ALPHA = 0.58;
const BRUSH_KEY = 'fog-brush';
const BRUSH_PX = 128;
/** Above tall bodies, below hp bars / names (DEPTH_OVERLAY = 100000). */
const DEPTH_FOG = 50000;

/**
 * Dark layer over the world outside the own team's vision. A low-resolution RenderTexture is filled dark and
 * soft circles are erased at each vision source, about 15 times per second. Purely cosmetic.
 */
export class FogLayer {
  private readonly rt: Phaser.GameObjects.RenderTexture;
  private readonly brush: Phaser.GameObjects.Image;
  private nextAt = 0;

  constructor(private readonly scene: Phaser.Scene, private readonly map: MapDef) {
    const w = Math.ceil((map.cols * map.tileSize) / CELL);
    const h = Math.ceil((map.rows * map.tileSize) / CELL);
    if (!scene.textures.exists(BRUSH_KEY)) {
      const tex = scene.textures.createCanvas(BRUSH_KEY, BRUSH_PX, BRUSH_PX);
      if (tex) {
        const ctx = tex.getContext();
        const c = BRUSH_PX / 2;
        const grad = ctx.createRadialGradient(c, c, c * 0.62, c, c, c);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, BRUSH_PX, BRUSH_PX);
        tex.refresh();
      }
    }
    this.rt = scene.add.renderTexture(0, 0, w, h).setOrigin(0, 0).setScale(CELL).setDepth(DEPTH_FOG);
    this.rt.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.brush = scene.make.image({ key: BRUSH_KEY, add: false });
    this.rt.fill(FOG_COLOR, FOG_ALPHA);
  }

  /** Call every frame; redraws at most every UPDATE_MS. Hidden outside a running match. */
  update(snap: Snapshot, myTeam: Team | null): void {
    const on = myTeam !== null && snap.phase === 'playing' && snap.local !== null;
    this.rt.setVisible(on);
    if (!on) return;
    const now = this.scene.time.now;
    if (now < this.nextAt) return;
    this.nextAt = now + UPDATE_MS;
    const cam = this.scene.cameras.main;
    const view = cam.worldView;
    this.rt.clear();
    this.rt.fill(FOG_COLOR, FOG_ALPHA);
    for (const s of visionSources(snap, myTeam!, this.map)) {
      // Skip circles that cannot reach the camera view (cheap culling).
      if (s.x + s.r < view.x || s.x - s.r > view.right || s.y + s.r < view.y || s.y - s.r > view.bottom) continue;
      this.brush.setPosition(s.x / CELL, s.y / CELL).setScale((s.r * 2) / CELL / BRUSH_PX);
      this.rt.erase(this.brush);
    }
  }

  destroy(): void {
    this.rt.destroy();
    this.brush.destroy();
  }
}
