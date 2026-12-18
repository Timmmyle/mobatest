import Phaser from 'phaser';
import { shade, css } from './colors';

function canvasTex(scene: Phaser.Scene, key: string, w: number, h: number): CanvasRenderingContext2D | null {
  if (scene.textures.exists(key)) return null;
  const tex = scene.textures.createCanvas(key, Math.ceil(w), Math.ceil(h));
  return tex ? tex.getContext() : null;
}

function refresh(scene: Phaser.Scene, key: string): void {
  (scene.textures.get(key) as Phaser.Textures.CanvasTexture).refresh();
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Margin around baked textures (world px). */
export const PAD = 4;

/** Shared 2x2 white texture for bars (tint + scale). */
export function whiteKey(scene: Phaser.Scene): string {
  const key = 'px-white';
  const ctx = canvasTex(scene, key, 2, 2);
  if (ctx) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 2, 2);
    refresh(scene, key);
  }
  return key;
}

/** Ground disc: shadow + team ring (flat 0.5 ellipse). Center of texture = feet. */
export function ringTexture(scene: Phaser.Scene, r: number, team: number): { key: string } {
  const key = `ring-${Math.round(r)}-${team}`;
  const W = r * 2.5 + PAD * 2;
  const H = r * 1.25 + PAD * 2;
  const ctx = canvasTex(scene, key, W, H);
  if (ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(W / 2, H / 2, r, r * 0.475, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = css(team);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(W / 2, H / 2, r * 1.25 - 1.5, r * 0.625 - 1.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    refresh(scene, key);
  }
  return { key };
}

/** Red lock ellipse for the target mark. */
export function lockTexture(scene: Phaser.Scene, r: number): string {
  const key = `lock-${Math.round(r)}`;
  const W = r * 3.1 + PAD * 2;
  const H = r * 1.55 + PAD * 2;
  const ctx = canvasTex(scene, key, W, H);
  if (ctx) {
    ctx.strokeStyle = '#ff2a2a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(W / 2, H / 2, r * 1.55 - 2, r * 0.775 - 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    refresh(scene, key);
  }
  return key;
}

export interface BodyTex { key: string; w: number; h: number }

/** Standing rounded body (feet at bottom-center). `mode`: normal with letter, 'flash' red, 'lock' red outline. */
export function bodyTexture(
  scene: Phaser.Scene, w: number, h: number, fill: number, team: number, letter: string, mode: 'normal' | 'flash' | 'lock',
): BodyTex {
  const key = `body-${mode}-${Math.round(w)}-${Math.round(h)}-${fill}-${team}-${letter}`;
  const W = w + PAD * 2;
  const H = h + PAD * 2;
  const ctx = canvasTex(scene, key, W, H);
  if (ctx) {
    const rad = Math.min(w / 2, h / 3);
    const x = PAD;
    const y = PAD;
    if (mode === 'flash') {
      ctx.fillStyle = 'rgba(255,30,30,0.85)';
      rr(ctx, x, y, w, h, rad);
      ctx.fill();
    } else if (mode === 'lock') {
      ctx.strokeStyle = '#ff2a2a';
      ctx.lineWidth = 3;
      rr(ctx, x - 2.5, y - 2.5, w + 5, h + 5, rad + 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = css(fill);
      rr(ctx, x, y, w, h, rad);
      ctx.fill();
      ctx.save();
      rr(ctx, x, y, w, h, rad);
      ctx.clip();
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.fillRect(x, y + h * 0.6, w, h * 0.4);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(x + 3, y + 3, w - 6, 4);
      ctx.fillStyle = css(team);
      ctx.fillRect(x, y + h * 0.66, w, 3);
      ctx.restore();
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 2;
      rr(ctx, x + 1, y + 1, w - 2, h - 2, rad);
      ctx.stroke();
      ctx.fillStyle = css(shade(fill, 0.25));
      ctx.font = `bold ${Math.max(8, Math.round(h * 0.45))}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter, x + w / 2, y + h * 0.4);
    }
    refresh(scene, key);
  }
  return { key, w: W, h: H };
}

/** Two eye dots. */
export function faceTexture(scene: Phaser.Scene): string {
  const key = 'face-dots';
  const ctx = canvasTex(scene, key, 12, 4);
  if (ctx) {
    ctx.fillStyle = '#111';
    ctx.fillRect(1, 0, 3, 4);
    ctx.fillRect(8, 0, 3, 4);
    refresh(scene, key);
  }
  return key;
}
