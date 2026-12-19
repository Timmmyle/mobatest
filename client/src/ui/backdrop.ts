import Phaser from 'phaser';
import { WORLD_COLOR } from '../render/colors';

interface Mote { x: number; y: number; s: number; v: number; c: number; a: number }

/** Animated menu background: dark gradient, a glowing "rift" crack, and drifting colored pixel motes. */
export class Backdrop {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly motes: Mote[] = [];
  private readonly bands: number[] = [];
  private w = 0;
  private h = 0;

  constructor(private readonly scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(-10);
    for (let i = 0; i < 12; i++) {
      const c = Phaser.Display.Color.Interpolate.ColorWithColor(new Phaser.Display.Color(8, 10, 24), new Phaser.Display.Color(30, 18, 52), 11, i);
      this.bands.push(Phaser.Display.Color.GetColor(c.r, c.g, c.b));
    }
    const colors = Object.values(WORLD_COLOR);
    for (let i = 0; i < 56; i++) {
      this.motes.push({
        x: Math.random(),
        y: Math.random(),
        s: 2 + Math.floor(Math.random() * 3) * 2,
        v: 0.012 + Math.random() * 0.03,
        c: colors[i % colors.length]!,
        a: 0.25 + Math.random() * 0.55,
      });
    }
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
  }

  update(dtMs: number): void {
    const { g, w, h } = this;
    if (!w) return;
    const t = this.scene.time.now / 1000;
    g.clear();
    // Vertical gradient in 12 bands.
    for (let i = 0; i < 12; i++) g.fillStyle(this.bands[i]!, 1).fillRect(0, (h * i) / 12, w, h / 12 + 1);
    // Rift crack: a jagged diagonal line with a pulsing glow.
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.6);
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i <= 14; i++) {
      const k = i / 14;
      pts.push({ x: w * (0.15 + 0.7 * k) + Math.sin(i * 12.9) * 22, y: h * (0.9 - 0.8 * k) + Math.cos(i * 7.3) * 18 });
    }
    for (const [lw, a, col] of [[16, 0.08 + pulse * 0.05, 0x8e44ad], [8, 0.18 + pulse * 0.1, 0x00e5ff], [3, 0.9, 0xffffff]] as const) {
      g.lineStyle(lw, col, a).beginPath().moveTo(pts[0]!.x, pts[0]!.y);
      for (const p of pts) g.lineTo(p.x, p.y);
      g.strokePath();
    }
    // Drifting motes (snapped to a 2 px grid for a pixel look).
    for (const m of this.motes) {
      m.y -= (m.v * dtMs) / 1000;
      if (m.y < -0.02) { m.y = 1.02; m.x = Math.random(); }
      const x = Math.round((m.x * w + Math.sin(t + m.x * 9) * 10) / 2) * 2;
      const y = Math.round((m.y * h) / 2) * 2;
      g.fillStyle(m.c, m.a).fillRect(x, y, m.s, m.s);
    }
  }

  destroy(): void {
    this.g.destroy();
  }
}
