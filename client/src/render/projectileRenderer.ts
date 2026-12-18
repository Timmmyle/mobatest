import Phaser from 'phaser';
import type { Snapshot } from '../net';
import { projectilesOf, type ProjectileLike } from './frameState';
import { teamColor, shade } from './colors';
import { tallDepth } from './depth';

/** Height above the ground at which projectiles fly (world px). */
const FLY_H = 24;

/** Orb + trail drawn 24px above the ground with a small ground shadow. Pooled by projectile id. */
export class ProjectileLayer {
  private readonly items = new Map<string, { g: Phaser.GameObjects.Graphics; seen: boolean }>();

  constructor(private readonly scene: Phaser.Scene) {}

  private create(p: ProjectileLike): Phaser.GameObjects.Graphics {
    const g = this.scene.add.graphics();
    const col = teamColor(p.team);
    const r = Math.max(5, p.radius);
    const dx = Math.cos(p.angle);
    const dy = Math.sin(p.angle);
    // Ground shadow.
    g.fillStyle(0x000000, 0.3);
    g.fillEllipse(0, 0, r * 1.6, r * 0.8);
    // Trail behind the orb (screen offset equals ground offset in this projection).
    for (let i = 4; i >= 1; i--) {
      g.fillStyle(col, 0.12 + (4 - i) * 0.05);
      g.fillCircle(-dx * i * r * 0.9, -FLY_H - dy * i * r * 0.9, r * (1 - i * 0.14));
    }
    g.fillStyle(shade(col, 0.8), 1);
    g.fillCircle(0, -FLY_H, r);
    g.fillStyle(0xffffff, 0.95);
    g.fillCircle(0, -FLY_H, r * 0.5);
    g.lineStyle(2, col, 1);
    g.strokeCircle(0, -FLY_H, r);
    return g;
  }

  sync(snap: Snapshot): void {
    for (const it of this.items.values()) it.seen = false;
    for (const p of projectilesOf(snap)) {
      let it = this.items.get(p.id);
      if (!it) {
        it = { g: this.create(p), seen: true };
        this.items.set(p.id, it);
      }
      it.seen = true;
      const y = Math.round(p.y);
      it.g.setPosition(Math.round(p.x), y).setDepth(tallDepth(y));
    }
    for (const [id, it] of this.items) {
      if (!it.seen) {
        it.g.destroy();
        this.items.delete(id);
      }
    }
  }
}
