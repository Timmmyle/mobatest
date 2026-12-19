import Phaser from 'phaser';
import { DEPTH_GROUND } from './depth';

const LIFE_MS = 700;

interface Burst { g: Phaser.GameObjects.Graphics; born: number }

/** Short light burst (rising ring + beam) where a hero vanishes from / arrives at after a completed recall. Pooled. */
export class RecallFx {
  private readonly live: Burst[] = [];
  private readonly free: Phaser.GameObjects.Graphics[] = [];

  constructor(private readonly scene: Phaser.Scene) {}

  burst(x: number, y: number): void {
    const g = this.free.pop() ?? this.scene.add.graphics();
    g.setPosition(Math.round(x), Math.round(y)).setDepth(DEPTH_GROUND + 5).setVisible(true);
    this.live.push({ g, born: this.scene.time.now });
  }

  update(): void {
    const now = this.scene.time.now;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const b = this.live[i]!;
      const k = (now - b.born) / LIFE_MS;
      if (k >= 1) {
        b.g.clear().setVisible(false);
        this.free.push(b.g);
        this.live.splice(i, 1);
        continue;
      }
      const e = 1 - (1 - k) * (1 - k);
      b.g.clear();
      b.g.fillStyle(0xbfdbfe, 0.5 * (1 - k)).fillRect(-14, -150 * e - 20, 28, 150 * e + 20);
      b.g.fillStyle(0xffffff, 0.7 * (1 - k)).fillRect(-6, -150 * e - 20, 12, 150 * e + 20);
      b.g.lineStyle(4, 0x93c5fd, 1 - k).strokeEllipse(0, 0, 40 + 120 * e, 16 + 50 * e);
      b.g.lineStyle(2, 0xffffff, (1 - k) * 0.8).strokeEllipse(0, 0, 20 + 70 * e, 8 + 28 * e);
    }
  }

  destroy(): void {
    for (const b of this.live) b.g.destroy();
    for (const g of this.free) g.destroy();
    this.live.length = 0;
    this.free.length = 0;
  }
}
