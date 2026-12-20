import type Phaser from 'phaser';
import type { ZoneView } from '../net';

type G = Phaser.GameObjects.Graphics;

/** Zone fx ids that animate (redrawn ~15 times a second instead of once). */
export const ANIMATED_ZONES: ReadonlySet<string> = new Set(['firewall', 'energyShield', 'soulCurse', 'trapSnare']);

const rnd = (i: number, s: number): number => {
  const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * Paints the persistent zones of the newer skills around (0, 0) (the caller positions/rotates the graphics).
 * Returns false when the zone fx has no special look (the caller draws the generic fill).
 * `friendly`: the zone belongs to the local team (hidden traps are only ever shown to their owners).
 */
export function paintZone(g: G, z: ZoneView, edge: number, now: number, heroColor: number, friendly: boolean): boolean {
  switch (z.fx) {
    case 'firewall':
      if (z.shape === 'rect') paintFirewall(g, z, now);
      else return false;
      return true;
    case 'energyShield':
      if (z.shape === 'rect') paintEnergyShield(g, z, edge, now);
      else return false;
      return true;
    case 'soulCurse':
      if (z.shape === 'circle') paintSoulCurse(g, z.radius, edge, now);
      else return false;
      return true;
    case 'trapSnare':
      if (z.shape === 'circle') paintTrap(g, z, now, friendly);
      else return false;
      return true;
    default:
      void heroColor;
      return false;
  }
}

/** Pyra 2: a wall of flickering flames on a hot glowing strip. */
function paintFirewall(g: G, z: ZoneView, now: number): void {
  const L = z.length;
  const W = z.width;
  g.fillStyle(0x7c2d12, 0.4).fillRect(-L / 2, -W / 2, L, W);
  g.fillStyle(0xf97316, 0.3).fillRect(-L / 2, -W / 4, L, W / 2);
  const seed = Math.floor(now / 110);
  const n = Math.max(6, Math.floor(L / 22));
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (i + 0.5) * (L / n);
    const hgt = 26 + rnd(i, seed) * 22;
    const sway = (rnd(i, seed + 5) - 0.5) * 8;
    g.fillStyle(0xdc2626, 0.85).fillTriangle(x - 12, 6, x + 12, 6, x + sway, -hgt);
    g.fillStyle(0xfb923c, 0.95).fillTriangle(x - 8, 6, x + 8, 6, x + sway * 0.7, -hgt * 0.7);
    g.fillStyle(0xfef08a, 1).fillTriangle(x - 4, 6, x + 4, 6, x + sway * 0.4, -hgt * 0.38);
  }
  g.lineStyle(3, 0xfdba74, 0.9).strokeRect(-L / 2, -W / 2, L, W);
}

/** Atlas-7 2: cyan hex-pattern energy panel with a scan line sweeping along it. */
function paintEnergyShield(g: G, z: ZoneView, edge: number, now: number): void {
  const L = z.length;
  const W = z.width;
  const flick = 0.85 + 0.15 * Math.sin(now / 60);
  g.fillStyle(0x22d3ee, 0.28 * flick).fillRect(-L / 2, -W / 2, L, W);
  g.fillStyle(0xa5f3fc, 0.22).fillRect(-L / 2, -W / 6, L, W / 3);
  g.lineStyle(1, 0xcffafe, 0.55);
  for (let x = -L / 2 + 10; x < L / 2; x += 20) {
    g.lineBetween(x, -W / 2, x + 8, 0).lineBetween(x + 8, 0, x, W / 2);
  }
  const sx = -L / 2 + ((now / 5) % L);
  g.fillStyle(0xffffff, 0.55).fillRect(sx, -W / 2, 6, W);
  g.lineStyle(4, 0xcffafe, 0.95).strokeRect(-L / 2, -W / 2, L, W);
  g.lineStyle(2, edge, 0.9).strokeRect(-L / 2 - 3, -W / 2 - 3, L + 6, W + 6);
  g.fillStyle(0xffffff, 1).fillRect(-L / 2 - 4, -W / 2 - 4, 8, 8).fillRect(L / 2 - 4, -W / 2 - 4, 8, 8).fillRect(-L / 2 - 4, W / 2 - 4, 8, 8).fillRect(L / 2 - 4, W / 2 - 4, 8, 8);
}

/** Mor'Ghul 3: green miasma disc with a rotating pentagram, drifting souls and bone marks. */
function paintSoulCurse(g: G, r: number, edge: number, now: number): void {
  g.fillStyle(0x365314, 0.3).fillCircle(0, 0, r);
  g.fillStyle(0x65a30d, 0.14).fillCircle(0, 0, r * 0.7);
  g.lineStyle(4, edge, 0.95).strokeCircle(0, 0, r);
  g.lineStyle(2, 0xbef264, 0.7).strokeCircle(0, 0, r * 0.92);
  const rot = now / 2500;
  const R = r * 0.62;
  g.lineStyle(2, 0xa3e635, 0.7);
  g.beginPath();
  for (let i = 0; i <= 5; i++) {
    const a = rot + ((i * 2) % 5) * ((Math.PI * 2) / 5) - Math.PI / 2;
    if (i === 0) g.moveTo(Math.cos(a) * R, Math.sin(a) * R);
    else g.lineTo(Math.cos(a) * R, Math.sin(a) * R);
  }
  g.strokePath();
  g.lineStyle(2, 0x84cc16, 0.55).strokeCircle(0, 0, R);
  // Souls drifting upward.
  for (let i = 0; i < 14; i++) {
    const t = (now / 2200 + rnd(i, 1)) % 1;
    const a = rnd(i, 2) * Math.PI * 2;
    const d = Math.sqrt(rnd(i, 3)) * r * 0.9;
    const px = Math.cos(a) * d;
    const py = Math.sin(a) * d * 0.9 - t * 40;
    g.fillStyle(0xecfccb, 0.8 * (1 - t)).fillCircle(px, py, 3.5 * (1 - t * 0.5));
    g.fillStyle(0xa3e635, 0.35 * (1 - t)).fillCircle(px, py, 7 * (1 - t * 0.5));
  }
  // Tiny skull marks around the rim.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + rot * 0.5;
    const px = Math.cos(a) * r * 0.85;
    const py = Math.sin(a) * r * 0.85;
    g.fillStyle(0xe7e5e4, 0.85).fillCircle(px, py, 5).fillRect(px - 3, py + 3, 6, 3);
    g.fillStyle(0x1a2e05, 1).fillRect(px - 3, py - 1, 2, 2).fillRect(px + 1, py - 1, 2, 2);
  }
}

/** Ion 2: a mine seen only by its owner's team: dashed teal ring, circuit cross, blinking LED (fast while arming). */
function paintTrap(g: G, z: ZoneView, now: number, friendly: boolean): void {
  const r = z.radius;
  const arming = z.armed === false;
  const blink = Math.floor(now / (arming ? 120 : 480)) % 2 === 0;
  g.fillStyle(0x0f766e, friendly ? 0.18 : 0.08).fillCircle(0, 0, r);
  const n = 16;
  g.lineStyle(3, 0x2dd4bf, friendly ? 0.9 : 0.4);
  const rot = now / 4000;
  for (let i = 0; i < n; i += 2) {
    const a0 = rot + (i / n) * Math.PI * 2;
    g.beginPath().arc(0, 0, r, a0, a0 + (Math.PI * 2) / n, false).strokePath();
  }
  g.lineStyle(2, 0x5eead4, 0.8).strokeCircle(0, 0, r * 0.45);
  g.lineBetween(-r * 0.7, 0, -r * 0.45, 0).lineBetween(r * 0.45, 0, r * 0.7, 0).lineBetween(0, -r * 0.7, 0, -r * 0.45).lineBetween(0, r * 0.45, 0, r * 0.7);
  g.fillStyle(blink ? (arming ? 0xfde047 : 0xf0fdfa) : 0x134e4a, 1).fillCircle(0, 0, 6);
  g.lineStyle(2, 0x042f2e, 1).strokeCircle(0, 0, 6);
}
