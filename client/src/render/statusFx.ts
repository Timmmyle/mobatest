import Phaser from 'phaser';
import type { EntityView } from '../net';
import { DEPTH_GROUND, tallDepth } from './depth';
import { frame } from './frameState';
import type { StatusLook } from './skillLogic';
import { statusTracker, type BuffKind } from './statusTracker';

type G = Phaser.GameObjects.Graphics;

const rnd = (i: number, s: number): number => {
  const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Everything the status effect painter needs about the unit it decorates (feet at x, y). */
export interface StatusFxInput {
  e: EntityView;
  x: number;
  y: number;
  timeMs: number;
  now: number;
  r: number;
  w: number;
  h: number;
  dead: boolean;
  moving: boolean;
}

export interface StatusFxOut {
  /** Body lift in px (knock-up / knock-back hop). */
  lift: number;
  /** Ground shadow scale 0..1 (shrinks while airborne). */
  shadow: number;
  /** Draw the unit semi-transparent (untargetable). */
  ghost: boolean;
  /** Looks currently active, deduplicated, in a stable order (feeds the small legend icons). */
  looks: StatusLook[];
}

const NONE: StatusFxOut = { lift: 0, shadow: 1, ghost: false, looks: [] };

/** Small round icons (about 14px) used in the status row above the hp bar. */
export function drawStatusIcon(g: G, look: StatusLook, cx: number, cy: number, now: number): void {
  g.fillStyle(0x000000, 0.6).fillCircle(cx, cy, 9);
  switch (look) {
    case 'stun':
      for (let i = 0; i < 3; i++) {
        const a = now / 220 + (i * Math.PI * 2) / 3;
        g.fillStyle(0xfde047, 1).fillCircle(cx + Math.cos(a) * 6, cy + Math.sin(a) * 2.5, 2.2);
      }
      break;
    case 'freeze':
      g.lineStyle(2, 0xbae6fd, 1);
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        g.lineBetween(cx - Math.cos(a) * 6, cy - Math.sin(a) * 6, cx + Math.cos(a) * 6, cy + Math.sin(a) * 6);
      }
      break;
    case 'shock':
      g.lineStyle(2, 0xfde047, 1).beginPath().moveTo(cx + 2, cy - 7).lineTo(cx - 3, cy).lineTo(cx + 1, cy).lineTo(cx - 2, cy + 7).strokePath();
      break;
    case 'vines':
    case 'root':
      g.lineStyle(2, 0x4ade80, 1).strokeEllipse(cx - 3.5, cy, 8, 5).strokeEllipse(cx + 3.5, cy, 8, 5);
      break;
    case 'snare':
      g.lineStyle(2, 0x94a3b8, 1).strokeRoundedRect(cx - 7, cy - 3, 8, 6, 2).strokeRoundedRect(cx - 1, cy - 3, 8, 6, 2);
      g.fillStyle(0x2dd4bf, 1).fillCircle(cx, cy, 1.5);
      break;
    case 'slow':
      g.lineStyle(2, 0x38bdf8, 1);
      g.beginPath().moveTo(cx - 5, cy - 5).lineTo(cx, cy - 1).lineTo(cx + 5, cy - 5).strokePath();
      g.beginPath().moveTo(cx - 5, cy + 1).lineTo(cx, cy + 5).lineTo(cx + 5, cy + 1).strokePath();
      break;
    case 'silence':
      g.fillStyle(0xf8fafc, 1).fillRoundedRect(cx - 7, cy - 6, 14, 10, 3).fillTriangle(cx - 3, cy + 3, cx + 1, cy + 3, cx - 4, cy + 8);
      g.lineStyle(2, 0xef4444, 1).lineBetween(cx - 4, cy - 3, cx + 4, cy + 1).lineBetween(cx - 4, cy + 1, cx + 4, cy - 3);
      break;
    case 'taunt':
      g.fillStyle(0xef4444, 1).fillRect(cx - 1.5, cy - 6, 3, 8).fillRect(cx - 1.5, cy + 4, 3, 3);
      break;
    case 'nearsight':
      g.lineStyle(2, 0xa78bfa, 1).strokeEllipse(cx, cy, 12, 7);
      g.fillStyle(0xa78bfa, 1).fillCircle(cx, cy, 2.2);
      g.lineStyle(2, 0x0b0f1a, 1).lineBetween(cx - 6, cy + 4, cx + 6, cy - 4);
      break;
    case 'airborne':
      g.lineStyle(2, 0xfef08a, 1).beginPath().moveTo(cx, cy + 4).lineTo(cx, cy - 5).strokePath();
      g.beginPath().moveTo(cx - 4, cy - 1).lineTo(cx, cy - 6).lineTo(cx + 4, cy - 1).strokePath();
      g.fillStyle(0xffffff, 0.5).fillEllipse(cx, cy + 6, 9, 3);
      break;
    case 'knockback':
      g.lineStyle(2, 0xfb923c, 1).lineBetween(cx - 6, cy, cx + 4, cy).lineBetween(cx + 1, cy - 4, cx + 5, cy).lineBetween(cx + 1, cy + 4, cx + 5, cy);
      g.lineBetween(cx - 6, cy - 4, cx - 3, cy - 4).lineBetween(cx - 6, cy + 4, cx - 3, cy + 4);
      break;
    case 'pull':
      g.lineStyle(2, 0x67e8f9, 1).lineBetween(cx + 6, cy, cx - 4, cy).lineBetween(cx - 1, cy - 4, cx - 5, cy).lineBetween(cx - 1, cy + 4, cx - 5, cy);
      g.fillStyle(0x94a3b8, 1).fillCircle(cx + 5, cy, 2);
      break;
    case 'undying':
      g.fillStyle(0xef4444, 1).fillCircle(cx - 2.6, cy - 1.5, 3.2).fillCircle(cx + 2.6, cy - 1.5, 3.2).fillTriangle(cx - 5.6, cy, cx + 5.6, cy, cx, cy + 6);
      g.lineStyle(1.5, 0xffffff, 1).lineBetween(cx - 1, cy - 3, cx + 1, cy + 1);
      break;
    case 'untargetable':
      g.lineStyle(2, 0xe5e7eb, 0.9).strokeCircle(cx, cy, 5);
      g.lineStyle(2, 0xe5e7eb, 0.9).lineBetween(cx - 4, cy + 4, cx + 4, cy - 4);
      break;
    case 'stealth':
      g.lineStyle(2, 0xc4b5fd, 1).strokeEllipse(cx, cy, 12, 7);
      g.fillStyle(0xc4b5fd, 1).fillCircle(cx, cy, 2);
      break;
  }
}

/** Order the legend icons / the effect painting in. */
const ORDER: readonly StatusLook[] = [
  'freeze', 'stun', 'shock', 'airborne', 'knockback', 'pull', 'snare', 'vines', 'root', 'taunt', 'silence', 'slow', 'nearsight', 'undying',
  'untargetable', 'stealth',
];


interface Inst {
  look: StatusLook;
  type: string;
  start: number;
  endsAt: number;
  src: string;
  born: number;
}

/**
 * Per-entity painter of status effects. Two lazily created graphics: a ground one (shadow-level things: chains,
 * vines, drag, tethers, auras) and a body one drawn in front of the unit (ice block, stars, bubbles, arcs).
 * Nothing is allocated while the unit has no status; graphics are cleared (not recreated) every frame they are used.
 */
export class StatusFx {
  private gg: G | null = null;
  private bg: G | null = null;
  private drawn = false;
  private readonly inst = new Map<string, Inst>();

  constructor(private readonly scene: Phaser.Scene) {}

  update(i: StatusFxInput): StatusFxOut {
    const { e, timeMs, now } = i;
    if (i.dead) {
      this.inst.clear();
      this.clearGfx();
      return NONE;
    }
    // Maintain status instances (type -> look/start/source).
    const active = new Set<string>();
    for (const st of e.statuses) {
      if (st.endsAt <= timeMs) continue;
      active.add(st.type);
      let it = this.inst.get(st.type);
      if (!it) {
        it = { look: statusTracker.lookOf(e.id, st.type), type: st.type, start: timeMs, endsAt: st.endsAt, src: '', born: now };
        this.inst.set(st.type, it);
      } else if (now - it.born < 300) {
        it.look = statusTracker.lookOf(e.id, st.type);
      }
      it.endsAt = st.endsAt;
      if ((st.type === 'taunt' || st.type === 'pull') && !it.src && now - it.born < 600) it.src = statusTracker.sourceOf(st.type, e.team);
    }
    for (const k of this.inst.keys()) if (!active.has(k)) this.inst.delete(k);
    const buffs = statusTracker.buffsOn(e.id);

    if (this.inst.size === 0 && buffs.length === 0) {
      this.clearGfx();
      return NONE;
    }
    const looks: StatusLook[] = [];
    for (const it of this.inst.values()) if (!looks.includes(it.look)) looks.push(it.look);
    looks.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));

    // Lift / shadow from forced movement.
    let lift = 0;
    for (const it of this.inst.values()) {
      if (it.look !== 'airborne' && it.look !== 'knockback') continue;
      const total = Math.max(200, it.endsAt - it.start);
      const p = Math.min(1, Math.max(0, (timeMs - it.start) / total));
      lift = Math.max(lift, (it.look === 'airborne' ? 38 : 12) * Math.sin(Math.PI * p));
    }
    const gg = this.ground();
    const bg = this.front();
    gg.clear().setPosition(i.x, i.y).setDepth(DEPTH_GROUND + 0.35);
    bg.clear().setPosition(i.x, Math.round(i.y - lift)).setDepth(tallDepth(i.y) + 0.3);
    this.drawn = true;
    for (const look of looks) this.paint(look, gg, bg, i, now);
    this.paintBuffs(buffs, gg, bg, i, now);
    return { lift, shadow: 1 - Math.min(0.6, lift / 70), ghost: looks.includes('untargetable'), looks };
  }

  private ground(): G {
    return (this.gg ??= this.scene.add.graphics());
  }

  private front(): G {
    return (this.bg ??= this.scene.add.graphics());
  }

  private clearGfx(): void {
    if (!this.drawn) return;
    this.gg?.clear();
    this.bg?.clear();
    this.drawn = false;
  }

  private srcPos(look: StatusLook): { x: number; y: number } | null {
    for (const it of this.inst.values()) {
      if (it.look !== look || !it.src) continue;
      const s = frame.snap?.heroes.find((h) => h.id === it.src);
      if (s) return { x: s.x, y: s.y };
    }
    return null;
  }

  private paint(look: StatusLook, gg: G, bg: G, i: StatusFxInput, now: number): void {
    const { r, w, h } = i;
    switch (look) {
      case 'stun': {
        // Three big sparkling stars orbiting the head.
        for (let k = 0; k < 3; k++) {
          const a = now / 260 + (k * Math.PI * 2) / 3;
          const sx = Math.cos(a) * (r + 6);
          const sy = -h - 4 + Math.sin(a) * 6;
          bg.fillStyle(0xfde047, 1).fillCircle(sx, sy, 3.2);
          bg.lineStyle(2, 0xfef9c3, 1).lineBetween(sx - 6, sy, sx + 6, sy).lineBetween(sx, sy - 6, sx, sy + 6);
        }
        break;
      }
      case 'freeze': {
        // Ice block around the body (clearly not the stun stars) + frost patch.
        gg.fillStyle(0xbae6fd, 0.3).fillEllipse(0, 0, r * 3.4, r * 1.6);
        gg.lineStyle(2, 0xe0f2fe, 0.9).strokeEllipse(0, 0, r * 3.4, r * 1.6);
        bg.fillStyle(0x7dd3fc, 0.5).fillRoundedRect(-w / 2 - 5, -h - 6, w + 10, h + 9, 4);
        bg.fillStyle(0xe0f2fe, 0.35).fillRect(-w / 2 - 1, -h - 2, w + 2, 6);
        bg.lineStyle(3, 0xe0f2fe, 1).strokeRoundedRect(-w / 2 - 5, -h - 6, w + 10, h + 9, 4);
        bg.lineStyle(2, 0xffffff, 0.85);
        bg.lineBetween(-w / 2 + 2, -h * 0.55, -w / 6, -h * 0.85).lineBetween(w / 6, -h * 0.25, w / 2 - 2, -h * 0.5);
        bg.fillStyle(0xe0f2fe, 0.95);
        for (let k = -1; k <= 1; k++) bg.fillTriangle(k * w * 0.32 - 5, -h - 6, k * w * 0.32 + 5, -h - 6, k * w * 0.32, -h - 15 - (k === 0 ? 4 : 0));
        break;
      }
      case 'shock': {
        // Crackling yellow arcs around the body, re-rolled ~12 times a second.
        const seed = Math.floor(now / 80);
        bg.lineStyle(2, 0xfde047, 0.95);
        for (let k = 0; k < 3; k++) {
          const a0 = rnd(k, seed) * Math.PI * 2;
          let px = Math.cos(a0) * (w * 0.6);
          let py = -h * 0.5 + Math.sin(a0) * (h * 0.55);
          bg.beginPath().moveTo(px, py);
          for (let s = 1; s <= 4; s++) {
            px += (rnd(k * 9 + s, seed + 3) - 0.5) * 16;
            py += (rnd(k * 9 + s, seed + 7) - 0.5) * 16;
            bg.lineTo(px, py);
          }
          bg.strokePath();
        }
        bg.fillStyle(0xfef9c3, 0.35).fillRoundedRect(-w / 2 - 2, -h - 2, w + 4, h + 4, 6);
        bg.fillStyle(0xfde047, 1).fillCircle(Math.cos(now / 120) * (r + 4), -h - 2, 2);
        break;
      }
      case 'vines':
      case 'root': {
        // Green vines coiling up from the ground, with leaves.
        gg.lineStyle(4, 0x15803d, 1).strokeEllipse(0, 0, r * 2.2, r * 0.95);
        gg.lineStyle(2, 0x4ade80, 1).strokeEllipse(0, -1, r * 2.2, r * 0.95);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + 0.4;
          const bx = Math.cos(a) * r * 1.0;
          const by = Math.sin(a) * r * 0.45;
          const top = 8 + (k % 3) * 5 + Math.sin(now / 300 + k) * 1.5;
          bg.lineStyle(3, 0x16a34a, 1).lineBetween(bx, by, bx + Math.cos(a) * 3, by - top);
          bg.fillStyle(0x86efac, 1).fillTriangle(bx, by - top, bx + 6, by - top - 2, bx + 2, by - top + 4);
        }
        break;
      }
      case 'snare': {
        // Metal shackles and chain links around the feet (tech snare).
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          const lx = Math.cos(a) * r * 1.15;
          const ly = Math.sin(a) * r * 0.55;
          gg.lineStyle(2, k % 2 ? 0x94a3b8 : 0xe2e8f0, 1).strokeRoundedRect(lx - 3, ly - 2, 6, 4, 1.5);
        }
        gg.fillStyle(0x2dd4bf, 0.28).fillEllipse(0, 0, r * 2.3, r * 1.1);
        bg.fillStyle(0x475569, 1).fillRect(-r * 0.9 - 2, -7, 5, 9).fillRect(r * 0.9 - 3, -7, 5, 9);
        bg.fillStyle(0x2dd4bf, 1).fillCircle(-r * 0.9 + 0.5, -3, 1.6).fillCircle(r * 0.9 - 0.5, -3, 1.6);
        if (Math.floor(now / 140) % 2 === 0) bg.fillStyle(0xf0fdfa, 1).fillCircle(0, -4, 2);
        break;
      }
      case 'slow': {
        // Blue drag: puddle ring, trailing speed lines behind the unit, sinking chevrons.
        gg.fillStyle(0x38bdf8, 0.2).fillEllipse(0, 0, r * 2.8, r * 1.3);
        gg.lineStyle(2, 0x38bdf8, 0.8).strokeEllipse(0, 0, r * 2.8, r * 1.3);
        const face = i.e.facing;
        const bx = -Math.cos(face);
        const by = -Math.sin(face) * 0.6;
        for (let k = 0; k < 3; k++) {
          const off = (k - 1) * 7;
          const len = 14 + ((now / 90 + k * 5) % 12);
          gg.lineStyle(2, 0x7dd3fc, 0.6 - k * 0.1).lineBetween(bx * r * 0.8 - by * off, by * r * 0.8 + bx * off * 0.5, bx * (r + len) - by * off, by * (r + len) + bx * off * 0.5 - 2);
        }
        const dy = ((now / 14) % 8);
        bg.lineStyle(2, 0x38bdf8, 0.9).beginPath().moveTo(-6, -h * 0.3 + dy).lineTo(0, -h * 0.3 + 5 + dy).lineTo(6, -h * 0.3 + dy).strokePath();
        break;
      }
      case 'silence': {
        // Crossed speech bubble beside the head.
        const bx = r + 14;
        const by = -h - 2;
        bg.fillStyle(0xf8fafc, 1).fillRoundedRect(bx - 11, by - 9, 22, 16, 5).fillTriangle(bx - 6, by + 6, bx - 1, by + 6, bx - 9, by + 13);
        bg.lineStyle(2, 0x111827, 1).strokeRoundedRect(bx - 11, by - 9, 22, 16, 5);
        bg.lineStyle(3, 0xef4444, 1).lineBetween(bx - 6, by - 5, bx + 6, by + 3).lineBetween(bx - 6, by + 3, bx + 6, by - 5);
        break;
      }
      case 'taunt': {
        // Anger mark + big red "!" over the head, dashed red line toward the taunter.
        const pul = 1 + Math.sin(now / 110) * 0.15;
        bg.fillStyle(0xdc2626, 1).fillRect(-2 * pul, -h - 22, 4 * pul, 12 * pul).fillRect(-2 * pul, -h - 6, 4 * pul, 4 * pul);
        const ax = -r - 10;
        const ay = -h - 2;
        bg.lineStyle(2.5, 0xef4444, 1);
        for (let k = 0; k < 4; k++) {
          const sx = k < 2 ? -1 : 1;
          const sy = k % 2 === 0 ? -1 : 1;
          bg.beginPath().moveTo(ax + sx * 2, ay + sy * 2).lineTo(ax + sx * 7, ay + sy * 2).lineTo(ax + sx * 7, ay + sy * 7).strokePath();
        }
        const s = this.srcPos('taunt');
        if (s) this.dashed(gg, 0, 0, s.x - i.x, s.y - i.y, 0xef4444, 0.85);
        break;
      }
      case 'knockback': {
        // Dust puffs and speed lines trailing behind.
        const back = i.e.facing;
        for (let k = 0; k < 4; k++) {
          const t = (now / 160 + k * 0.25) % 1;
          const dx = Math.cos(back) * (6 + t * 18) * (k % 2 ? 1 : -1);
          gg.fillStyle(0xd6d3d1, 0.55 * (1 - t)).fillCircle(dx + (k - 1.5) * 5, -t * 8, 3 + t * 4);
        }
        gg.lineStyle(3, 0xfb923c, 0.7).strokeEllipse(0, 0, r * 2.2, r * 1.0);
        break;
      }
      case 'airborne': {
        // The unit is lifted by the caller; here the sparkle ring under it and speed streaks.
        gg.lineStyle(2, 0xfef08a, 0.8).strokeEllipse(0, 0, r * 2.4, r * 1.1);
        bg.lineStyle(2, 0xfef9c3, 0.8);
        for (let k = -1; k <= 1; k++) bg.lineBetween(k * 9, 4 + (now / 30 + k * 4) % 10, k * 9, 12 + (now / 30 + k * 4) % 10);
        break;
      }
      case 'pull': {
        const s = this.srcPos('pull');
        if (s) {
          const dx = s.x - i.x;
          const dy = s.y - i.y;
          const len = Math.hypot(dx, dy) || 1;
          const n = Math.min(24, Math.floor(len / 12));
          for (let k = 0; k <= n; k++) {
            const t = k / n;
            gg.fillStyle(k % 2 ? 0xcbd5e1 : 0x64748b, 1).fillRect(dx * t - 2.5, dy * t - 2.5, 5, 5);
          }
          gg.lineStyle(2, 0x67e8f9, 0.5).lineBetween(0, 0, dx, dy);
        }
        gg.lineStyle(3, 0x67e8f9, 0.8).strokeEllipse(0, 0, r * 2.2, r * 1.0);
        break;
      }
      case 'undying': {
        // Red death-defying aura: pulsing ring and outline, embers rising.
        const pul = 0.55 + Math.sin(now / 140) * 0.25;
        gg.fillStyle(0xdc2626, 0.22 * pul + 0.1).fillEllipse(0, 0, r * 3.6, r * 1.7);
        gg.lineStyle(3, 0xef4444, pul + 0.3).strokeEllipse(0, 0, r * 3.6, r * 1.7);
        gg.lineStyle(2, 0xfca5a5, 0.7).strokeEllipse(0, 0, r * 2.6, r * 1.2);
        bg.fillStyle(0xdc2626, 0.16 + pul * 0.1).fillRoundedRect(-w / 2 - 5, -h - 5, w + 10, h + 8, 8);
        bg.lineStyle(3, 0xef4444, pul + 0.3).strokeRoundedRect(-w / 2 - 4, -h - 4, w + 8, h + 6, 8);
        for (let k = 0; k < 7; k++) {
          const t = (now / 700 + k / 7) % 1;
          bg.fillStyle(k % 2 ? 0xfca5a5 : 0xfb923c, 1 - t).fillRect(Math.round((rnd(k, 1) - 0.5) * w * 1.3), Math.round(-t * (h + 14)), 2, 2);
        }
        break;
      }
      case 'untargetable': {
        bg.lineStyle(2, 0xe5e7eb, 0.9);
        const dash = Math.floor(now / 120) % 2;
        for (let k = 0; k < 8; k++) if ((k + dash) % 2 === 0) bg.lineBetween(-w / 2 + k * (w / 8), -h - 3, -w / 2 + (k + 1) * (w / 8), -h - 3);
        break;
      }
      case 'nearsight': {
        // Dark blindfold bar across the eyes + dim ground ring.
        bg.fillStyle(0x0b0f1a, 0.85).fillRect(-w / 2, -h * 0.82, w, 6);
        gg.lineStyle(2, 0x6d28d9, 0.6).strokeEllipse(0, 0, r * 2.4, r * 1.1);
        break;
      }
      case 'stealth':
        break;
    }
  }

  /** Dashed line from (x0, y0) to (x1, y1) in local coordinates. */
  private dashed(g: G, x0: number, y0: number, x1: number, y1: number, color: number, alpha: number): void {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1) return;
    const ux = (x1 - x0) / len;
    const uy = (y1 - y0) / len;
    g.lineStyle(2, color, alpha);
    const n = Math.min(40, Math.floor(len / 16));
    for (let k = 0; k < n; k++) g.lineBetween(x0 + ux * k * 16, y0 + uy * k * 16, x0 + ux * (k * 16 + 8), y0 + uy * (k * 16 + 8));
  }

  /** Timed skill buffs the snapshot does not carry (attack speed, move speed, lifesteal). */
  private paintBuffs(buffs: readonly BuffKind[], gg: G, bg: G, i: StatusFxInput, now: number): void {
    const { r, w, h } = i;
    for (const b of buffs) {
      switch (b) {
        case 'attackSpeed': {
          gg.lineStyle(2, 0xfde047, 0.8).strokeEllipse(0, 0, r * 2.6, r * 1.2);
          for (let k = 0; k < 2; k++) {
            const t = (now / 500 + k * 0.5) % 1;
            const y = -t * (h + 6);
            bg.lineStyle(3, 0xfde047, 1 - t);
            bg.beginPath().moveTo(w / 2 + 3, y).lineTo(w / 2 + 8, y - 4).lineTo(w / 2 + 3, y - 8).strokePath();
            bg.beginPath().moveTo(-w / 2 - 3, y).lineTo(-w / 2 - 8, y - 4).lineTo(-w / 2 - 3, y - 8).strokePath();
          }
          break;
        }
        case 'moveSpeed': {
          gg.lineStyle(2, 0x67e8f9, 0.7).strokeEllipse(0, 0, r * 2.6, r * 1.2);
          const bx = -Math.cos(i.e.facing);
          for (let k = 0; k < 3; k++) {
            const t = (now / 260 + k / 3) % 1;
            gg.lineStyle(2, 0xcffafe, 0.8 * (1 - t)).lineBetween(bx * (r + t * 20), (k - 1) * 7 - 2, bx * (r + 10 + t * 20), (k - 1) * 7 - 2);
          }
          break;
        }
        case 'lifesteal': {
          for (let k = 0; k < 4; k++) {
            const t = (now / 650 + k / 4) % 1;
            bg.fillStyle(0xef4444, 1 - t).fillCircle((rnd(k, 5) - 0.5) * w, -t * (h + 8), 2.5);
          }
          gg.lineStyle(2, 0xef4444, 0.6).strokeEllipse(0, 0, r * 2.6, r * 1.2);
          break;
        }
        default:
          gg.lineStyle(2, 0xffffff, 0.6).strokeEllipse(0, 0, r * 2.6, r * 1.2);
      }
    }
  }

  destroy(): void {
    this.gg?.destroy();
    this.bg?.destroy();
    this.gg = null;
    this.bg = null;
  }
}

