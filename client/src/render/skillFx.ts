import Phaser from 'phaser';
import { HEROES, type CastFxEvent, type Vec2 } from '@rift/shared';
import type { GameNet, Snapshot, ZoneView } from '../net';
import { TEAM_COLOR, WORLD_COLOR, NEUTRAL_COLOR, shade } from './colors';
import { DEPTH_GROUND } from './depth';
import { frame } from './frameState';
import { heroColor } from './heroInfo';
import { smokePuff } from './smoke';

const ENEMY_RED = 0xef4444;
const ZONE_FADE_MS = 400;

/** Every skill id of every known hero: tells skill projectiles (fx = skill id) from basic-attack ones. */
const SKILL_IDS = new Set<string>();
for (const hero of Object.values(HEROES)) for (const s of hero.skills) SKILL_IDS.add(s.id);

export function isSkillFx(fx: string): boolean {
  return SKILL_IDS.has(fx);
}

/** Owner hero of a skill visual, from the current snapshot (null if not visible). */
function ownerOf(id: string): { color: number; team: 'blue' | 'red' | 'neutral' } | null {
  const snap = frame.snap;
  if (!snap) return null;
  const h = snap.heroes.find((x) => x.id === id);
  if (h) return { color: heroColor(h), team: h.team };
  return null;
}

/** Fill = hero world color; stroke = red for enemies, team color for allies (GAME_DESIGN §2). */
export function fxColors(casterId: string): { fill: number; stroke: number } {
  const o = ownerOf(casterId);
  const myTeam = frame.snap?.local?.team;
  const fill = o?.color ?? WORLD_COLOR.light;
  const team = o?.team ?? 'neutral';
  const enemy = team !== 'neutral' && !!myTeam && team !== myTeam;
  return { fill, stroke: enemy ? ENEMY_RED : team === 'neutral' ? NEUTRAL_COLOR : TEAM_COLOR[team] };
}

interface Transient {
  objs: Phaser.GameObjects.Graphics[];
  born: number;
  life: number;
  /** k = progress 0..1. */
  tick(k: number): void;
}

/**
 * Placeholder visuals of skill blocks: one-shot effects from `castFx` events and persistent `zones` from the snapshot.
 * Everything is flat on the ground (world 1:1) except where noted.
 */
export class SkillFxLayer {
  private readonly live: Transient[] = [];
  private readonly zones = new Map<string, { g: Phaser.GameObjects.Graphics; seen: boolean; z: ZoneView }>();
  private readonly off: () => void;

  constructor(private readonly scene: Phaser.Scene, net: GameNet) {
    this.off = net.on('castFx', (ev) => this.spawn(ev));
  }

  private gfx(depth: number): Phaser.GameObjects.Graphics {
    return this.scene.add.graphics().setDepth(depth);
  }

  private add(objs: Phaser.GameObjects.Graphics[], life: number, tick: (k: number) => void): void {
    this.live.push({ objs, born: this.scene.time.now, life, tick });
  }

  private spawn(ev: CastFxEvent): void {
    const { fill, stroke } = fxColors(ev.casterId);
    const from = ev.from;
    const to: Vec2 = ev.to ?? ev.from;
    const life = Math.max(120, ev.durationMs ?? 300);
    const D = DEPTH_GROUND + 0.5;
    if (ev.kind === 'dash' && ev.skillId === 'thietnguu_2') {
      this.fxBullCharge(D, from, to, life);
      return;
    }
    if (this.spawnByFx(ev, D, from, to)) return;
    switch (ev.kind) {
      case 'projectile': {
        // The orb itself comes from snapshot.projectiles; only a muzzle flash here.
        const g = this.gfx(D);
        g.fillStyle(0xffffff, 0.9).fillCircle(0, 0, 14);
        g.lineStyle(3, fill, 1).strokeCircle(0, 0, 16);
        g.setPosition(from.x, from.y);
        this.add([g], 160, (k) => g.setAlpha(1 - k).setScale(1 + k));
        break;
      }
      case 'line': {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const len = Math.hypot(dx, dy) || ev.radius || 100;
        const w = ev.width ?? 60;
        const g = this.gfx(D);
        g.fillStyle(fill, 0.5).fillRect(0, -w / 2, len, w);
        g.lineStyle(3, stroke, 0.95).strokeRect(0, -w / 2, len, w);
        g.setPosition(from.x, from.y).setRotation(Math.atan2(dy, dx));
        this.add([g], Math.min(life, 350), (k) => g.setAlpha(1 - k));
        break;
      }
      case 'circle': {
        const r = ev.radius ?? 100;
        const g = this.gfx(D);
        g.fillStyle(fill, 0.45).fillCircle(0, 0, r);
        g.lineStyle(3, stroke, 1).strokeCircle(0, 0, r);
        g.setPosition(to.x, to.y);
        this.add([g], Math.min(life, 400), (k) => g.setAlpha(1 - k).setScale(0.9 + 0.1 * k));
        break;
      }
      case 'cone': {
        const r = ev.radius ?? 150;
        const half = Phaser.Math.DegToRad(ev.angleDeg ?? 90) / 2;
        const ang = Math.atan2(to.y - from.y, to.x - from.x);
        const g = this.gfx(D);
        g.fillStyle(fill, 0.45);
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, r, ang - half, ang + half, false);
        g.closePath();
        g.fillPath();
        g.lineStyle(3, stroke, 1).strokePath();
        g.setPosition(from.x, from.y);
        this.add([g], Math.min(life, 300), (k) => g.setAlpha(1 - k));
        break;
      }
      case 'dash':
      case 'leapToTarget': {
        // Streak from -> to with afterimage discs; fades out.
        const g = this.gfx(D);
        g.lineStyle(22, fill, 0.4).lineBetween(from.x, from.y, to.x, to.y);
        g.lineStyle(8, 0xffffff, 0.6).lineBetween(from.x, from.y, to.x, to.y);
        const n = 5;
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          g.fillStyle(stroke, 0.18 + 0.12 * t).fillEllipse(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, 36, 18);
        }
        this.add([g], Math.max(life, 280), (k) => g.setAlpha(1 - k));
        break;
      }
      case 'blink': {
        const a = this.gfx(D);
        a.lineStyle(4, fill, 1).strokeCircle(0, 0, 34).fillStyle(0xffffff, 0.7).fillCircle(0, 0, 20);
        a.setPosition(from.x, from.y);
        const b = this.gfx(D);
        b.lineStyle(4, stroke, 1).strokeCircle(0, 0, 30).fillStyle(0xffffff, 0.7).fillCircle(0, 0, 14);
        b.setPosition(to.x, to.y);
        this.add([a, b], 320, (k) => {
          a.setAlpha(1 - k).setScale(1 - k * 0.6);
          b.setAlpha(1 - k).setScale(0.6 + k * 0.9);
        });
        break;
      }
      case 'delay': {
        // Telegraph: faint red fill + outline at the final radius, a ring shrinking onto it.
        const r = ev.radius ?? 100;
        const base = this.gfx(DEPTH_GROUND + 0.1);
        base.fillStyle(ENEMY_RED, 0.18).fillCircle(0, 0, r);
        base.lineStyle(3, ENEMY_RED, 0.9).strokeCircle(0, 0, r);
        base.setPosition(to.x, to.y);
        const ring = this.gfx(DEPTH_GROUND + 0.11);
        ring.lineStyle(4, 0xfca5a5, 1).strokeCircle(0, 0, r);
        ring.setPosition(to.x, to.y);
        const total = Math.max(200, ev.durationMs ?? 1000);
        this.add([base, ring], total, (k) => {
          ring.setScale(1.5 - 1.5 * k * 0.9);
          base.setAlpha(0.7 + 0.3 * Math.sin(k * 20));
        });
        break;
      }
      case 'zone':
        break; // drawn from snapshot.zones
      default: {
        const r = ev.radius ?? 40;
        const g = this.gfx(D);
        g.lineStyle(3, stroke, 1).strokeCircle(0, 0, r).fillStyle(fill, 0.3).fillCircle(0, 0, r);
        g.setPosition(to.x, to.y);
        this.add([g], Math.min(life, 350), (k) => g.setAlpha(1 - k).setScale(0.7 + 0.5 * k));
      }
    }
  }

  /** Skill-specific looks chosen by fx name (data-driven, never by hero id). Returns true when handled. */
  private spawnByFx(ev: CastFxEvent, D: number, from: Vec2, to: Vec2): boolean {
    switch (ev.fx) {
      case 'earthquake': {
        const r = ev.radius ?? 300;
        const g = this.gfx(D);
        g.fillStyle(0x78716c, 0.35).fillCircle(0, 0, r);
        g.lineStyle(4, 0x292524, 1).strokeCircle(0, 0, r);
        // Jagged cracks radiating out from the center.
        g.lineStyle(3, 0x1c1917, 0.95);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2 + 0.3;
          let px = 0;
          let py = 0;
          g.beginPath().moveTo(0, 0);
          for (let seg = 1; seg <= 4; seg++) {
            const d = (r * seg) / 4;
            const jit = (((i * 7 + seg * 13) % 9) - 4) * 0.05;
            px = Math.cos(a + jit) * d;
            py = Math.sin(a + jit) * d;
            g.lineTo(px, py);
          }
          g.strokePath();
        }
        g.setPosition(to.x, to.y);
        const ring = this.gfx(D + 0.01);
        ring.lineStyle(6, 0xd6d3d1, 0.9).strokeCircle(0, 0, r);
        ring.setPosition(to.x, to.y);
        this.add([g, ring], 900, (k) => {
          g.setAlpha(Math.min(1, (1 - k) * 1.6));
          ring.setScale(0.2 + 0.8 * Math.min(1, k * 3)).setAlpha(1 - k);
        });
        const cam = this.scene.cameras.main;
        if (Math.hypot(from.x - (cam.scrollX + cam.width / 2), from.y - (cam.scrollY + cam.height / 2)) < 700) cam.shake(260, 0.006);
        return true;
      }
      case 'assassinate': {
        // Slash streak across the target plus an X mark.
        const g = this.gfx(DEPTH_GROUND + 0.9);
        g.lineStyle(5, 0xffffff, 1).lineBetween(-34, -34, 34, 34);
        g.lineStyle(9, 0x7c3aed, 0.6).lineBetween(-34, -34, 34, 34);
        g.lineStyle(4, 0xef4444, 1).lineBetween(-22, 22, 22, -22);
        g.lineStyle(4, 0xef4444, 1).lineBetween(-22, -22, 22, 22);
        g.setPosition(to.x, to.y - 20);
        const trail = this.gfx(D);
        trail.lineStyle(14, 0x2e1f47, 0.5).lineBetween(from.x, from.y, to.x, to.y);
        trail.lineStyle(4, 0xc4b5fd, 0.8).lineBetween(from.x, from.y, to.x, to.y);
        this.add([g, trail], 420, (k) => {
          g.setAlpha(1 - k).setScale(1.2 - 0.3 * k);
          trail.setAlpha(1 - k);
        });
        return true;
      }
      case 'smoke':
        smokePuff(this.scene, from.x, from.y);
        return true;
      case 'goldenBell':
        this.fxGoldenBell(D, from, ev.radius ?? 250);
        return true;
      case 'lionRoar':
        this.fxLionRoar(D, from, ev.radius ?? 400);
        return true;
      case 'spearThrust':
        this.fxSpearThrust(D, from, to, ev.width ?? 70);
        return true;
      case 'spearSpin':
        this.fxSpearSpin(D, from, ev.radius ?? 250);
        return true;
      case 'shadowClaw':
        this.fxShadowClaw(D, from, to, ev.radius ?? 260, ev.angleDeg ?? 80);
        return true;
      case 'iceRing':
        this.fxIceRing(D, to, ev.radius ?? 200);
        return true;
      case 'scatterShot':
        this.fxScatterShot(D, from, to, ev.radius ?? 450, ev.angleDeg ?? 50);
        return true;
      case 'grenade':
        if (ev.kind !== 'circle') return false; // launch = generic muzzle flash; the blast is the circle event
        this.fxGrenadeBlast(D, to, ev.radius ?? 180);
        return true;
      case 'machineGun': {
        // Tiny muzzle spark (fires ~10x/s while channeling).
        const g = this.gfx(D + 0.2);
        g.fillStyle(0xfde047, 0.95).fillCircle(0, 0, 7);
        g.fillStyle(0xffffff, 1).fillCircle(0, 0, 3.5);
        g.setPosition(from.x, from.y);
        this.add([g], 90, (k) => g.setAlpha(1 - k));
        return true;
      }
      case 'stoneSkin':
        this.fxStoneRing(D, from, ev.radius ?? 300);
        return true;
      case 'nightfall':
      case 'blizzard':
        return true; // persistent zones, drawn from snapshot.zones (drawZone)
      default:
        return false;
    }
  }

  /** Thiết Ngưu 1: golden bell ring around the caster (r250). */
  private fxGoldenBell(D: number, c: Vec2, r: number): void {
    const g = this.gfx(D);
    g.fillStyle(0xfcd34d, 0.22).fillCircle(0, 0, r);
    g.lineStyle(4, 0xfbbf24, 1).strokeCircle(0, 0, r);
    g.lineStyle(2, 0xfff7d6, 0.9).strokeCircle(0, 0, r * 0.82);
    g.setPosition(c.x, c.y);
    // Bell glyph rising above the caster.
    const bell = this.gfx(DEPTH_GROUND + 0.95);
    bell.fillStyle(0xfbbf24, 1).fillTriangle(-14, 0, 14, 0, 0, -26);
    bell.fillRect(-16, -2, 32, 5);
    bell.fillStyle(0x92400e, 1).fillCircle(0, 6, 4);
    bell.lineStyle(2, 0x78350f, 1).strokeTriangle(-14, 0, 14, 0, 0, -26);
    bell.setPosition(c.x, c.y - 40);
    this.add([g, bell], 650, (k) => {
      g.setAlpha(1 - k).setScale(0.35 + 0.65 * Math.min(1, k * 2.5));
      bell.setAlpha(1 - k * k).setY(c.y - 40 - k * 30).setRotation(Math.sin(k * 24) * 0.25 * (1 - k));
    });
  }

  /** Thiết Ngưu 3: three shockwave rings out to r400 with a short screen shake. */
  private fxLionRoar(D: number, c: Vec2, r: number): void {
    const objs: Phaser.GameObjects.Graphics[] = [];
    for (let i = 0; i < 3; i++) {
      const g = this.gfx(D + i * 0.01);
      g.lineStyle(6 - i, i === 0 ? 0xfff7d6 : 0xf97316, 1).strokeCircle(0, 0, r);
      g.setPosition(c.x, c.y);
      objs.push(g);
    }
    const fill = this.gfx(D - 0.01);
    fill.fillStyle(0xf97316, 0.2).fillCircle(0, 0, r);
    fill.setPosition(c.x, c.y);
    objs.push(fill);
    this.add(objs, 700, (k) => {
      for (let i = 0; i < 3; i++) {
        const kk = Math.min(1, Math.max(0, k * 1.6 - i * 0.18));
        objs[i]!.setScale(0.1 + 0.9 * kk).setAlpha(kk >= 1 ? Math.max(0, 1 - (k - 0.62) * 2.6) : 1 - kk * 0.4);
      }
      fill.setAlpha(1 - k);
    });
    const cam = this.scene.cameras.main;
    if (Math.hypot(c.x - (cam.scrollX + cam.width / 2), c.y - (cam.scrollY + cam.height / 2)) < 700) cam.shake(200, 0.004);
  }

  /** Thiết Ngưu 2 (dash, no fx key): bull charge, dust trail plus horn chevrons. */
  private fxBullCharge(D: number, from: Vec2, to: Vec2, life: number): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const g = this.gfx(D);
    g.fillStyle(0xd6b98c, 0.3);
    g.lineStyle(0, 0, 0);
    g.beginPath();
    const nx = -dy / len;
    const ny = dx / len;
    g.moveTo(from.x + nx * 40, from.y + ny * 40).lineTo(to.x + nx * 20, to.y + ny * 20).lineTo(to.x - nx * 20, to.y - ny * 20).lineTo(from.x - nx * 40, from.y - ny * 40).closePath().fillPath();
    g.lineStyle(5, 0xfbbf24, 0.9);
    for (let i = 1; i <= 4; i++) {
      const t = i / 4;
      const px = from.x + dx * t;
      const py = from.y + dy * t;
      g.lineBetween(px - dx / len * 14 + nx * 18, py - dy / len * 14 + ny * 18, px, py).lineBetween(px - dx / len * 14 - nx * 18, py - dy / len * 14 - ny * 18, px, py);
    }
    this.add([g], Math.max(life, 320), (k) => g.setAlpha(1 - k));
  }

  /** Ragna 1: spear streak (thin shaft + tip) over the faint hit lane. */
  private fxSpearThrust(D: number, from: Vec2, to: Vec2, w: number): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 450;
    const g = this.gfx(D);
    g.fillStyle(0x86efac, 0.18).fillRect(0, -w / 2, len, w);
    g.lineStyle(3, 0x14532d, 0.7).strokeRect(0, -w / 2, len, w);
    g.lineStyle(6, 0x92400e, 1).lineBetween(0, 0, len - 26, 0);
    g.fillStyle(0xe5e7eb, 1).fillTriangle(len - 30, -12, len - 30, 12, len + 8, 0);
    g.lineStyle(2, 0x111827, 1).strokeTriangle(len - 30, -12, len - 30, 12, len + 8, 0);
    g.setPosition(from.x, from.y).setRotation(Math.atan2(dy, dx));
    this.add([g], 320, (k) => g.setAlpha(1 - k * k).setScale(0.6 + 0.4 * Math.min(1, k * 4), 1));
  }

  /** Ragna 2: spear sweeping a full circle around the caster. */
  private fxSpearSpin(D: number, c: Vec2, r: number): void {
    const base = this.gfx(D);
    base.fillStyle(0x4ade80, 0.16).fillCircle(0, 0, r);
    base.lineStyle(3, 0x15803d, 0.9).strokeCircle(0, 0, r);
    base.setPosition(c.x, c.y);
    const spear = this.gfx(D + 0.02);
    spear.lineStyle(6, 0x92400e, 1).lineBetween(0, 0, r - 16, 0);
    spear.fillStyle(0xe5e7eb, 1).fillTriangle(r - 20, -10, r - 20, 10, r + 6, 0);
    for (let i = 1; i <= 5; i++) {
      spear.lineStyle(10, 0xbbf7d0, 0.28 - i * 0.045).beginPath().arc(0, 0, r - 20, -i * 0.28, -(i - 1) * 0.28, false).strokePath();
    }
    spear.setPosition(c.x, c.y);
    this.add([base, spear], 480, (k) => {
      spear.setRotation(k * Math.PI * 2 * 1.5).setAlpha(1 - k * k);
      base.setAlpha(1 - k);
    });
  }

  /** Vesk 1: three violet claw slashes fanned across the cone. */
  private fxShadowClaw(D: number, c: Vec2, to: Vec2, r: number, deg: number): void {
    const ang = Math.atan2(to.y - c.y, to.x - c.x);
    const half = Phaser.Math.DegToRad(deg) / 2;
    const g = this.gfx(D);
    g.fillStyle(0x2e1065, 0.32);
    g.beginPath().moveTo(0, 0).arc(0, 0, r, ang - half, ang + half, false).closePath().fillPath();
    for (let i = 0; i < 3; i++) {
      const a = ang + (i - 1) * half * 0.62;
      g.lineStyle(9, 0x7c3aed, 0.55).beginPath().arc(0, 0, r * (0.9 - Math.abs(i - 1) * 0.08), a - 0.2, a + 0.2, false).strokePath();
      g.lineStyle(3, 0xf5f3ff, 1).beginPath().arc(0, 0, r * (0.9 - Math.abs(i - 1) * 0.08), a - 0.2, a + 0.2, false).strokePath();
    }
    g.setPosition(c.x, c.y);
    this.add([g], 340, (k) => g.setAlpha(1 - k).setScale(0.85 + 0.15 * Math.min(1, k * 3)));
  }

  /** Nguyệt Cơ 2 blast (after the 1s telegraph): crystal burst with ice spikes. */
  private fxIceRing(D: number, c: Vec2, r: number): void {
    const g = this.gfx(D);
    g.fillStyle(0xbae6fd, 0.4).fillCircle(0, 0, r);
    g.lineStyle(4, 0xe0f2fe, 1).strokeCircle(0, 0, r);
    g.fillStyle(0xe0f2fe, 0.9);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.15;
      const l = r * (0.5 + 0.35 * (((i * 5) % 3) / 2));
      g.fillTriangle(Math.cos(a) * 8 + Math.cos(a + 1.57) * 7, Math.sin(a) * 8 + Math.sin(a + 1.57) * 7, Math.cos(a) * 8 - Math.cos(a + 1.57) * 7, Math.sin(a) * 8 - Math.sin(a + 1.57) * 7, Math.cos(a) * l, Math.sin(a) * l);
    }
    g.lineStyle(2, 0x38bdf8, 0.9).strokeCircle(0, 0, r * 0.6);
    g.setPosition(c.x, c.y);
    this.add([g], 700, (k) => g.setAlpha(1 - k * k).setScale(0.4 + 0.6 * Math.min(1, k * 4)));
  }

  /** Rex 1 / passive: fan of pellet streaks inside the cone. */
  private fxScatterShot(D: number, c: Vec2, to: Vec2, r: number, deg: number): void {
    const ang = Math.atan2(to.y - c.y, to.x - c.x);
    const half = Phaser.Math.DegToRad(deg) / 2;
    const g = this.gfx(D);
    g.fillStyle(0xfde047, 0.16);
    g.beginPath().moveTo(0, 0).arc(0, 0, r, ang - half, ang + half, false).closePath().fillPath();
    g.lineStyle(2, 0xfbbf24, 0.8).strokePath();
    for (let i = 0; i < 9; i++) {
      const a = ang - half + (half * 2 * (i + 0.5)) / 9;
      const l = r * (0.7 + 0.3 * ((i * 7) % 4) / 3);
      g.lineStyle(3, 0xffffff, 0.95).lineBetween(Math.cos(a) * 30, Math.sin(a) * 30, Math.cos(a) * l, Math.sin(a) * l);
      g.fillStyle(0xfbbf24, 1).fillCircle(Math.cos(a) * l, Math.sin(a) * l, 3);
    }
    g.setPosition(c.x, c.y);
    this.add([g], 260, (k) => g.setAlpha(1 - k));
  }

  /** Rex 2 blast: fire burst, shock ring and outward push arrows. */
  private fxGrenadeBlast(D: number, c: Vec2, r: number): void {
    const g = this.gfx(D);
    g.fillStyle(0xf97316, 0.45).fillCircle(0, 0, r);
    g.fillStyle(0xfde047, 0.7).fillCircle(0, 0, r * 0.55);
    g.fillStyle(0xffffff, 0.9).fillCircle(0, 0, r * 0.22);
    g.lineStyle(4, 0x7c2d12, 1).strokeCircle(0, 0, r);
    g.lineStyle(3, 0xffffff, 0.9);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.lineBetween(Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62, Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
    }
    g.setPosition(c.x, c.y);
    this.add([g], 480, (k) => g.setAlpha(1 - k * k).setScale(0.45 + 0.55 * Math.min(1, k * 3.5)));
    const cam = this.scene.cameras.main;
    if (Math.hypot(c.x - (cam.scrollX + cam.width / 2), c.y - (cam.scrollY + cam.height / 2)) < 600) cam.shake(140, 0.003);
  }

  /** Gorrum 2: stone slow ring (r300): dust ripple with pebbles flung outward. */
  private fxStoneRing(D: number, c: Vec2, r: number): void {
    const g = this.gfx(D);
    g.fillStyle(0x78716c, 0.26).fillCircle(0, 0, r);
    g.lineStyle(5, 0x57534e, 1).strokeCircle(0, 0, r);
    g.lineStyle(2, 0xd6d3d1, 0.8).strokeCircle(0, 0, r * 0.86);
    g.setPosition(c.x, c.y);
    const chips = this.gfx(D + 0.02);
    chips.fillStyle(0xa8a29e, 1).lineStyle(2, 0x292524, 1);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      chips.fillRect(Math.cos(a) * r * 0.9 - 4, Math.sin(a) * r * 0.9 - 4, 8, 8).strokeRect(Math.cos(a) * r * 0.9 - 4, Math.sin(a) * r * 0.9 - 4, 8, 8);
    }
    chips.setPosition(c.x, c.y);
    this.add([g, chips], 800, (k) => {
      const e = Math.min(1, k * 2.4);
      g.setScale(0.2 + 0.8 * e).setAlpha(1 - k * k);
      chips.setScale(0.2 + 0.8 * e).setAlpha(1 - k);
    });
  }

  /** Vesk 3: big dim dome, dim for both teams; the rim is red to enemies, violet to allies. */
  private paintNightfall(g: Phaser.GameObjects.Graphics, r: number, edge: number): void {
    for (let i = 0; i < 4; i++) g.fillStyle(0x0b0618, 0.14).fillCircle(0, 0, r * (1 - i * 0.12));
    g.fillStyle(0x1e1b4b, 0.12).fillCircle(0, 0, r * 0.4);
    g.lineStyle(4, edge, 0.95).strokeCircle(0, 0, r);
    g.lineStyle(2, 0xa78bfa, 0.5).strokeCircle(0, 0, r * 0.97);
    g.fillStyle(0xddd6fe, 0.8);
    for (let i = 0; i < 28; i++) {
      const a = i * 2.399;
      const d = r * Math.sqrt((i + 0.5) / 28) * 0.92;
      g.fillRect(Math.round(Math.cos(a) * d), Math.round(Math.sin(a) * d), 2, 2);
    }
  }

  /** Nguyệt Cơ 3: pale blizzard disc with snow specks (the zone graphic slowly rotates, see sync). */
  private paintBlizzard(g: Phaser.GameObjects.Graphics, r: number, edge: number): void {
    g.fillStyle(0xbae6fd, 0.26).fillCircle(0, 0, r);
    g.fillStyle(0xe0f2fe, 0.14).fillCircle(0, 0, r * 0.62);
    g.lineStyle(4, edge, 0.95).strokeCircle(0, 0, r);
    g.lineStyle(2, 0xffffff, 0.45).strokeCircle(0, 0, r * 0.78);
    g.fillStyle(0xffffff, 0.95);
    for (let i = 0; i < 70; i++) {
      const a = i * 2.399;
      const d = r * Math.sqrt((i + 0.5) / 70) * 0.96;
      const s = i % 3 === 0 ? 4 : 2;
      g.fillRect(Math.round(Math.cos(a) * d), Math.round(Math.sin(a) * d), s, s);
    }
    g.lineStyle(3, 0xe0f2fe, 0.5);
    for (let i = 0; i < 3; i++) g.beginPath().arc(0, 0, r * (0.35 + i * 0.22), i * 2.1, i * 2.1 + 1.6, false).strokePath();
  }

  private drawZone(g: Phaser.GameObjects.Graphics, z: ZoneView): void {
    const { fill, stroke } = fxColors(z.ownerId);
    const team = z.team;
    const myTeam = frame.snap?.local?.team;
    const edge = myTeam && team !== myTeam ? ENEMY_RED : stroke;
    g.clear();
    if (z.shape === 'circle' && (z.fx === 'nightfall' || z.fx === 'blizzard')) {
      if (z.fx === 'nightfall') this.paintNightfall(g, z.radius, edge);
      else this.paintBlizzard(g, z.radius, edge);
      return;
    }
    g.fillStyle(shade(fill, 0.9), 0.3);
    g.lineStyle(3, edge, 0.95);
    if (z.shape === 'circle') {
      g.fillCircle(0, 0, z.radius);
      g.strokeCircle(0, 0, z.radius);
      g.lineStyle(1, 0xffffff, 0.25).strokeCircle(0, 0, z.radius * 0.7);
    } else {
      g.fillRect(-z.length / 2, -z.width / 2, z.length, z.width);
      g.strokeRect(-z.length / 2, -z.width / 2, z.length, z.width);
    }
  }

  sync(snap: Snapshot): void {
    const now = this.scene.time.now;
    for (const it of this.zones.values()) it.seen = false;
    for (const z of snap.zones) {
      let it = this.zones.get(z.id);
      if (!it) {
        it = { g: this.gfx(DEPTH_GROUND + 0.1), seen: true, z };
        this.drawZone(it.g, z);
        this.zones.set(z.id, it);
      }
      it.seen = true;
      it.z = z;
      const left = z.endsAt - snap.timeMs;
      const fade = left < ZONE_FADE_MS ? Math.max(0, left / ZONE_FADE_MS) : 1;
      const pulse = 0.88 + 0.12 * Math.sin(now / 180);
      it.g.setPosition(Math.round(z.x), Math.round(z.y)).setRotation(z.shape === 'rect' ? z.angle : z.fx === 'blizzard' ? now / 3000 : 0).setAlpha(fade * (z.fx === 'nightfall' ? 1 : pulse));
    }
    for (const [id, it] of this.zones) {
      if (!it.seen) {
        it.g.destroy();
        this.zones.delete(id);
      }
    }
    for (let i = this.live.length - 1; i >= 0; i--) {
      const t = this.live[i]!;
      const k = (now - t.born) / t.life;
      if (k >= 1) {
        for (const o of t.objs) o.destroy();
        this.live.splice(i, 1);
      } else {
        t.tick(k);
      }
    }
  }

  destroy(): void {
    this.off();
    for (const t of this.live) for (const o of t.objs) o.destroy();
    for (const it of this.zones.values()) it.g.destroy();
    this.live.length = 0;
    this.zones.clear();
  }
}
