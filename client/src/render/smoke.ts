import Phaser from 'phaser';
import { DEPTH_OVERLAY } from './depth';

const PUFF_MS = 520;

/** Short purple-grey smoke cloud at a ground point (Kage vanishing / appearing). Self-cleaning, tween driven. */
export function smokePuff(scene: Phaser.Scene, x: number, y: number): void {
  const g = scene.add.graphics().setDepth(DEPTH_OVERLAY - 2).setPosition(Math.round(x), Math.round(y));
  const blobs: [number, number, number][] = [[0, -14, 16], [-14, -6, 12], [14, -6, 12], [-6, -26, 11], [8, -24, 10]];
  const col = { v: 0 };
  scene.tweens.add({
    targets: col,
    v: 1,
    duration: PUFF_MS,
    onUpdate: () => {
      const k = col.v;
      g.clear();
      for (const [bx, by, br] of blobs) {
        g.fillStyle(0x6b5b8c, 0.55 * (1 - k)).fillCircle(bx * (1 + k), by - k * 14, br * (1 + k * 0.8));
        g.fillStyle(0xc4b5fd, 0.25 * (1 - k)).fillCircle(bx * (1 + k) - 2, by - k * 14 - 2, br * 0.5 * (1 + k));
      }
    },
    onComplete: () => g.destroy(),
  });
}
