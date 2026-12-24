import type Phaser from 'phaser';
import type { ZoneView } from '../net';
import { DEPTH_GROUND, tallDepth } from './depth';
import { artScale, artTexture } from './heroRig';

/** World px per art pixel of the flames. */
const SCALE = 2;
const FRAME_MS = 110;
/** Distance between two flames along the wall. */
const STEP = 20;
/** Size of the pixels of the burnt ground and the sparks. */
const PX = 4;
/** Flames start at the centre and run outwards (ms per world px), each growing for GROW_MS. */
const SPREAD = 0.9;
const GROW_MS = 160;

const rnd = (i: number, s: number): number => {
  const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

interface Flame { img: Phaser.GameObjects.Image; delay: number; phase: number; size: number }

/** Pyra 2: pixel-art flames that always stand upright on screen, sorted with the units, on burnt ground. */
export class FireWall {
  private readonly flames: Flame[] = [];
  private readonly ground: Phaser.GameObjects.Graphics;
  private readonly sparks: Phaser.GameObjects.Graphics;
  private lastFrame = -1;

  /** Null when the pictures are not loaded (the caller then draws its simple version). */
  static create(scene: Phaser.Scene, z: ZoneView, now: number): FireWall | null {
    const frames = ['flame1', 'flame2'].map((f) => artTexture(scene, 'pyra', f));
    return frames.every((f) => f !== null) ? new FireWall(scene, z, now, frames) : null;
  }

  private constructor(scene: Phaser.Scene, private readonly z: ZoneView, private readonly born: number, private readonly frames: string[]) {
    const cos = Math.cos(z.angle);
    const sin = Math.sin(z.angle);
    this.ground = scene.add.graphics().setDepth(DEPTH_GROUND + 0.1);
    this.sparks = scene.add.graphics().setDepth(tallDepth(z.y + (Math.abs(sin) * z.length) / 2 + z.width));
    this.paintGround(cos, sin);
    const n = Math.max(2, Math.round(z.length / STEP));
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < n - row; i++) {
        const along = -z.length / 2 + ((i + 0.5 + row * 0.5) / n) * z.length;
        const across = (row === 0 ? -0.22 : 0.22) * z.width + (rnd(i, row) - 0.5) * 6;
        const x = Math.round(z.x + cos * along - sin * across);
        const y = Math.round(z.y + sin * along + cos * across);
        const img = scene.add.image(x, y + 6, frames[0]!).setOrigin(0.5, 1).setDepth(tallDepth(y)).setFlipX(rnd(i, row + 3) > 0.5);
        this.flames.push({ img, delay: Math.abs(along) * SPREAD, phase: Math.floor(rnd(i, row + 7) * 4), size: 0.8 + rnd(i, row + 11) * 0.45 });
      }
    }
  }

  /** Burnt strip made of square pixels: dark inside, glowing embers, a ragged glowing border. */
  private paintGround(cos: number, sin: number): void {
    const { x, y, length, width } = this.z;
    const reach = (length + width) / 2;
    const g = this.ground.setPosition(Math.round(x), Math.round(y));
    for (let py = -Math.ceil(reach / PX); py <= reach / PX; py++) {
      for (let px = -Math.ceil(reach / PX); px <= reach / PX; px++) {
        const wx = px * PX;
        const wy = py * PX;
        const a = length / 2 - Math.abs(wx * cos + wy * sin);
        const b = width / 2 - Math.abs(-wx * sin + wy * cos);
        const edge = Math.min(a, b);
        if (edge < 0) continue;
        const r = rnd(px + 500, py + 500);
        if (edge < PX) g.fillStyle(r > 0.5 ? 0xe8641b : 0xa8371f, 0.9);
        else if (r > 0.93) g.fillStyle(0xff9a2e, 0.9);
        else if (r > 0.8) g.fillStyle(0x7a2320, 0.8);
        else g.fillStyle(r > 0.4 ? 0x24100e : 0x4a1518, 0.62);
        g.fillRect(wx, wy, PX, PX);
      }
    }
  }

  /** `fade`: 1 burning .. 0 burnt out. */
  update(now: number, fade: number): void {
    const age = now - this.born;
    const frame = Math.floor(now / FRAME_MS);
    const k = artScale(SCALE);
    for (const f of this.flames) {
      const grow = Math.min(1, Math.max(0, (age - f.delay) / GROW_MS)) * fade;
      f.img.setVisible(grow > 0.02).setScale(k * f.size, k * f.size * grow);
      if (frame !== this.lastFrame) {
        // 1, 2, mirrored 1, mirrored 2
        const step = (frame + f.phase) % 4;
        f.img.setTexture(this.frames[step % 2]!).setFlipX(step >= 2);
      }
    }
    this.ground.setAlpha(Math.min(1, age / 200) * fade);
    if (frame !== this.lastFrame) this.paintSparks(now, fade);
    this.lastFrame = frame;
  }

  private paintSparks(now: number, fade: number): void {
    const { x, y, length, angle } = this.z;
    const g = this.sparks.clear();
    for (let i = 0; i < 12; i++) {
      const t = (now / 900 + rnd(i, 1)) % 1;
      const along = (rnd(i, 2 + Math.floor(now / 900 + rnd(i, 1))) - 0.5) * length;
      const sx = x + Math.cos(angle) * along + Math.sin(t * 6 + i) * 5;
      const sy = y + Math.sin(angle) * along - 22 - t * 34;
      g.fillStyle(t < 0.5 ? 0xffd35a : 0xe8641b, (1 - t) * fade).fillRect(Math.round(sx / 2) * 2, Math.round(sy / 2) * 2, 3, 3);
    }
  }

  destroy(): void {
    for (const f of this.flames) f.img.destroy();
    this.ground.destroy();
    this.sparks.destroy();
  }
}
