import Phaser from 'phaser';
import { shade, css } from './colors';
import { artTexture } from './heroRig';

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


/**
 * Small pixel-art emblem painted on the upper body of a hero (placeholder identity beyond color + letter).
 * Chunky 2px "pixels" via fillRect; area is the clipped body rect (x, y, w, h). Unknown ids paint nothing.
 */
function drawEmblem(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, w: number, h: number): void {
  const px = (c: string, ox: number, oy: number, pw = 2, ph = 2): void => {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x + ox), Math.round(y + oy), pw, ph);
  };
  const cx = w / 2;
  switch (id) {
    case 'thietnguu': {
      // Monk: gold prayer beads across the chest line and saffron shoulder sashes.
      for (let i = 0; i < 5; i++) px('#fcd34d', cx - 10 + i * 5, 4 + (i % 2 === 0 ? 1 : 0));
      px('#7c2d12', 0, h * 0.3, 4, h * 0.3);
      px('#7c2d12', w - 4, h * 0.3, 4, h * 0.3);
      px('#fde68a', 1, h * 0.3, 2, 2);
      px('#fde68a', w - 3, h * 0.3, 2, 2);
      break;
    }
    case 'ragna': {
      // Tribal hunter: three feathers on a headband and war paint stripes.
      px('#92400e', cx - 8, 6, 16, 2);
      px('#f8fafc', cx + 4, 0, 2, 7);
      px('#ef4444', cx + 6, 1, 2, 6);
      px('#fde047', cx + 8, 3, 2, 4);
      px('#052e16', 3, h * 0.62, 6, 2);
      px('#052e16', w - 9, h * 0.62, 6, 2);
      break;
    }
    case 'vesk': {
      // Wraith: dark pointed hood with a pale rim and claw marks.
      ctx.fillStyle = '#1b0a2a';
      ctx.beginPath();
      ctx.moveTo(x + cx, y - 1);
      ctx.lineTo(x + w + 1, y + h * 0.34);
      ctx.lineTo(x - 1, y + h * 0.34);
      ctx.closePath();
      ctx.fill();
      px('#c4b5fd', cx - 1, 1, 2, 2);
      px('#c4b5fd', 2, h * 0.58, 2, 6);
      px('#c4b5fd', 6, h * 0.58, 2, 6);
      px('#c4b5fd', w - 8, h * 0.58, 2, 6);
      break;
    }
    case 'nguyetco': {
      // Ice mage: crystal diamond above the chest and frost speckles.
      ctx.fillStyle = '#a5f3fc';
      ctx.beginPath();
      ctx.moveTo(x + cx, y + 1);
      ctx.lineTo(x + cx + 6, y + 8);
      ctx.lineTo(x + cx, y + 15);
      ctx.lineTo(x + cx - 6, y + 8);
      ctx.closePath();
      ctx.fill();
      px('#ffffff', cx - 1, 4, 2, 5);
      px('#e0f2fe', 3, h * 0.55, 2, 2);
      px('#e0f2fe', w - 5, h * 0.5, 2, 2);
      px('#e0f2fe', cx + 6, h * 0.62, 2, 2);
      break;
    }
    case 'rex': {
      // Mercenary: dark cap with a brim, cyan goggle lens, ammo belt.
      px('#1f2937', 0, 0, w, 6);
      px('#111827', 0, 6, w, 2);
      px('#22d3ee', cx - 9, 9, 6, 4);
      px('#22d3ee', cx + 3, 9, 6, 4);
      px('#ffffff', cx - 8, 10, 2, 1);
      px('#ffffff', cx + 4, 10, 2, 1);
      for (let i = 0; i < 5; i++) px('#fbbf24', 2 + i * ((w - 6) / 5), h * 0.66 - 2, 2, 3);
      break;
    }
    case 'atlas7': {
      // Guardian robot: heavy shoulder plates, wide visor slit with a cyan glow, chest core and rivets.
      px('#334155', 0, h * 0.18, 5, h * 0.2);
      px('#334155', w - 5, h * 0.18, 5, h * 0.2);
      px('#94a3b8', 1, h * 0.2, 3, 2);
      px('#94a3b8', w - 4, h * 0.2, 3, 2);
      px('#0f172a', 3, 5, w - 6, 7);
      px('#22d3ee', 5, 7, w - 10, 3);
      px('#ecfeff', cx - 2, 7, 4, 2);
      px('#0f172a', cx - 6, h * 0.5, 12, 10);
      px('#22d3ee', cx - 3, h * 0.5 + 3, 6, 4);
      px('#cbd5e1', 2, h * 0.5 + 4, 2, 2);
      px('#cbd5e1', w - 4, h * 0.5 + 4, 2, 2);
      break;
    }
    case 'kharzul': {
      // Demon blade: two curved horns, glowing slit eyes, a diagonal blood scar across the chest.
      ctx.fillStyle = '#1c0a10';
      ctx.beginPath();
      ctx.moveTo(x + 2, y + 6);
      ctx.lineTo(x - 2, y - 7);
      ctx.lineTo(x + 8, y + 2);
      ctx.closePath();
      ctx.moveTo(x + w - 2, y + 6);
      ctx.lineTo(x + w + 2, y - 7);
      ctx.lineTo(x + w - 8, y + 2);
      ctx.closePath();
      ctx.fill();
      px('#fca5a5', cx - 9, 9, 6, 2);
      px('#fca5a5', cx + 3, 9, 6, 2);
      for (let i = 0; i < 6; i++) px('#450a0a', 4 + i * ((w - 12) / 6), h * 0.4 + i * 3, 3, 3);
      for (let i = 0; i < 6; i++) px('#fb7185', 5 + i * ((w - 12) / 6), h * 0.4 + i * 3, 1, 1);
      break;
    }
    case 'ion': {
      // Assassin android: sleek dark helmet, one neon blade-shaped eye, glowing circuit lines.
      px('#042f2e', 0, 0, w, 9);
      px('#5eead4', 3, 5, w - 6, 2);
      px('#f0fdfa', w - 10, 5, 4, 2);
      px('#5eead4', cx - 1, 9, 2, h * 0.5);
      px('#5eead4', cx - 1, h * 0.45, 8, 2);
      px('#5eead4', cx + 7, h * 0.45, 2, 8);
      px('#5eead4', 4, h * 0.55, 6, 2);
      px('#5eead4', 4, h * 0.55, 2, 8);
      break;
    }
    case 'morghul': {
      // Necromancer: dark hood around a pale skull, green soul-flame eye sockets.
      ctx.fillStyle = '#1a2e05';
      ctx.beginPath();
      ctx.moveTo(x + cx, y - 2);
      ctx.lineTo(x + w + 1, y + h * 0.42);
      ctx.lineTo(x - 1, y + h * 0.42);
      ctx.closePath();
      ctx.fill();
      px('#e7e5e4', cx - 7, 5, 14, 11);
      px('#a8a29e', cx - 5, 16, 10, 3);
      px('#1a2e05', cx - 5, 8, 3, 4);
      px('#1a2e05', cx + 2, 8, 3, 4);
      px('#bef264', cx - 4, 9, 1, 2);
      px('#bef264', cx + 3, 9, 1, 2);
      px('#1a2e05', cx - 1, 13, 2, 2);
      px('#d9f99d', 3, h * 0.62, 2, 2);
      px('#d9f99d', w - 5, h * 0.58, 2, 2);
      break;
    }
    case 'lumen': {
      // Holy gunner: golden halo above the head, white-gold cross on the chest, light trim.
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x + cx, y + 3, 9, 3, 0, 0, Math.PI * 2);
      ctx.stroke();
      px('#ffffff', cx - 1, 1, 2, 1);
      px('#b45309', cx - 2, h * 0.38, 4, 14);
      px('#b45309', cx - 7, h * 0.38 + 4, 14, 4);
      px('#ffffff', cx - 1, h * 0.38 + 1, 2, 10);
      px('#ffffff', cx - 6, h * 0.38 + 5, 12, 2);
      px('#fbbf24', 0, h * 0.2, 3, 3);
      px('#fbbf24', w - 3, h * 0.2, 3, 3);
      break;
    }
    default:
      break;
  }
}

/** The servant's own picture (64x64 canvas, soles on row 60), cut to its size at hero scale. */
function drawnSkeleton(scene: Phaser.Scene, art: string): BodyTex {
  const w = 24 * 1.5;
  const h = 28 * 1.5;
  const key = 'skeleton-art';
  const ctx = canvasTex(scene, key, w + PAD * 2, h + PAD * 2);
  if (ctx) {
    const src = scene.textures.get(art).getSourceImage() as HTMLCanvasElement;
    const k = src.width / 64;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(src, 20 * k, 33 * k, 24 * k, 28 * k, PAD, PAD, w, h);
    refresh(scene, key);
  }
  return { key, w: w + PAD * 2, h: h + PAD * 2, drawn: true };
}

/** Mor'Ghul's skeleton servant: bone-white body, ribs, skull face and a green soul spark. Feet at bottom-center. */
export function skeletonTexture(scene: Phaser.Scene, w: number, h: number, team: number): BodyTex {
  const art = artTexture(scene, 'morghul', 'skeleton');
  if (art) return drawnSkeleton(scene, art);
  const key = `skeleton-${Math.round(w)}-${Math.round(h)}-${team}`;
  const W = w + PAD * 2;
  const H = h + PAD * 2;
  const ctx = canvasTex(scene, key, W, H);
  if (ctx) {
    const x = PAD;
    const y = PAD;
    const rad = Math.min(w / 2, h / 3);
    ctx.fillStyle = '#d6d3d1';
    rr(ctx, x, y, w, h, rad);
    ctx.fill();
    ctx.save();
    rr(ctx, x, y, w, h, rad);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(x, y + h * 0.7, w, h * 0.3);
    // Ribs.
    ctx.fillStyle = '#44403c';
    for (let i = 0; i < 3; i++) ctx.fillRect(x + 3, y + h * 0.45 + i * 4, w - 6, 2);
    ctx.fillRect(x + w / 2 - 1, y + h * 0.4, 2, h * 0.35);
    // Skull sockets and teeth.
    ctx.fillRect(x + w * 0.22, y + h * 0.16, w * 0.2, h * 0.17);
    ctx.fillRect(x + w * 0.58, y + h * 0.16, w * 0.2, h * 0.17);
    ctx.fillStyle = '#84cc16';
    ctx.fillRect(x + w * 0.28, y + h * 0.22, 2, 2);
    ctx.fillRect(x + w * 0.64, y + h * 0.22, 2, 2);
    ctx.fillStyle = css(team);
    ctx.fillRect(x, y + h * 0.78, w, 3);
    ctx.restore();
    ctx.strokeStyle = 'rgba(20,30,10,0.9)';
    ctx.lineWidth = 2;
    rr(ctx, x + 1, y + 1, w - 2, h - 2, rad);
    ctx.stroke();
    // Rusty sword.
    ctx.fillStyle = '#a8a29e';
    ctx.fillRect(x + w - 1, y - 2, 2, h * 0.6);
    ctx.fillStyle = '#78350f';
    ctx.fillRect(x + w - 3, y + h * 0.58, 6, 2);
    refresh(scene, key);
  }
  return { key, w: W, h: H };
}

export interface BodyTex { key: string; w: number; h: number; /** One finished picture instead of a baked box. */ drawn?: boolean }

/** Standing rounded body (feet at bottom-center). `mode`: normal with letter, 'flash' red, 'lock' red outline. */
export function bodyTexture(
  scene: Phaser.Scene, w: number, h: number, fill: number, team: number, letter: string, mode: 'normal' | 'flash' | 'lock', emblem = '',
): BodyTex {
  const key = `body-${mode}-${Math.round(w)}-${Math.round(h)}-${fill}-${team}-${letter}${emblem ? '-' + emblem : ''}`;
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
      if (emblem) drawEmblem(ctx, emblem, x, y, w, h);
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

/** Small minion body: melee = helmet + shield + sword, ranged = hood + bow. Same layout as bodyTexture (feet bottom-center). */
export function minionTexture(scene: Phaser.Scene, w: number, h: number, fill: number, team: number, kind: 'melee' | 'ranged'): BodyTex {
  const key = `minion-${kind}-${Math.round(w)}-${Math.round(h)}-${fill}-${team}`;
  const W = w + PAD * 2;
  const H = h + PAD * 2;
  const ctx = canvasTex(scene, key, W, H);
  if (ctx) {
    const x = PAD;
    const y = PAD;
    const rad = Math.min(w / 2, h / 3);
    ctx.fillStyle = css(fill);
    rr(ctx, x, y, w, h, rad);
    ctx.fill();
    ctx.save();
    rr(ctx, x, y, w, h, rad);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, y + h * 0.62, w, h * 0.38);
    if (kind === 'melee') {
      ctx.fillStyle = css(shade(fill, 0.55));
      ctx.fillRect(x, y, w, h * 0.3);
    } else {
      ctx.fillStyle = css(shade(fill, 0.7));
      ctx.fillRect(x, y, w, h * 0.38);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(x + w * 0.25, y + h * 0.14, w * 0.5, h * 0.2);
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 1.5;
    rr(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, rad);
    ctx.stroke();
    if (kind === 'melee') {
      ctx.fillStyle = css(team);
      ctx.fillRect(x - 3, y + h * 0.4, 6, 8);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 2.5, y + h * 0.4 + 0.5, 5, 7);
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(x + w - 1, y - 1, 2, h * 0.55);
      ctx.fillStyle = '#92400e';
      ctx.fillRect(x + w - 3, y + h * 0.55 - 1, 6, 2);
    } else {
      ctx.strokeStyle = '#d4a257';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x + w - 1, y + h * 0.5, h * 0.4, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      ctx.strokeStyle = '#f5f5f4';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + w - 1, y + h * 0.1);
      ctx.lineTo(x + w - 1, y + h * 0.9);
      ctx.stroke();
    }
    refresh(scene, key);
  }
  return { key, w: W, h: H };
}
