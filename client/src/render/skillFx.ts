import Phaser from 'phaser';
import { HEROES, type CastFxEvent, type Vec2 } from '@rift/shared';
import type { GameNet, Snapshot, ZoneView } from '../net';
import { TEAM_COLOR, WORLD_COLOR, NEUTRAL_COLOR, shade } from './colors';
import { DEPTH_GROUND, DEPTH_OVERLAY } from './depth';
import { frame } from './frameState';
import { heroColor } from './heroInfo';
import { smokePuff } from './smoke';
import { themeFor, type FxTheme } from './fxTheme';
import { delayHitFx, skillRefById } from './skillLogic';
import { FireWall } from './fireWall';
import { artScale, artTexture } from './heroRig';
import { RIGS } from './rigPose';
import { paintZone, ANIMATED_ZONES } from './zonePaint';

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
  private readonly zones = new Map<string, { g: Phaser.GameObjects.Graphics; seen: boolean; z: ZoneView; born: number; last: number; wall: FireWall | null; art: Phaser.GameObjects.Image | null }>();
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
    if (ev.kind === 'zoneTrigger') {
      this.fxTrapBurst(from.x, from.y, ev.radius ?? 60);
      return;
    }
    if (ev.kind === 'dash' && ev.skillId === 'atlas7_3') {
      this.fxMachineCharge(D, from, to, life, ev.width ?? 90);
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
        // Streak from -> to with afterimage discs, dust puffs and wind lines; fades out. Leaps arc and land with a ring.
        const leap = ev.kind === 'leapToTarget';
        const g = this.gfx(D);
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        g.lineStyle(22, fill, 0.4).lineBetween(from.x, from.y, to.x, to.y);
        g.lineStyle(8, 0xffffff, 0.6).lineBetween(from.x, from.y, to.x, to.y);
        const n = 5;
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          g.fillStyle(stroke, 0.18 + 0.12 * t).fillEllipse(from.x + dx * t, from.y + dy * t, 36, 18);
        }
        g.lineStyle(2, 0xffffff, 0.7);
        for (let i = -2; i <= 2; i++) {
          const o = i * 11;
          g.lineBetween(from.x + nx * o, from.y + ny * o, from.x + nx * o + dx * 0.7, from.y + ny * o + dy * 0.7);
        }
        g.fillStyle(0xd6d3d1, 0.5);
        for (let i = 0; i < 7; i++) g.fillCircle(from.x + dx * (i / 7) + nx * ((i % 3) - 1) * 12, from.y + dy * (i / 7) + ny * ((i % 3) - 1) * 12, 5 + (i % 3) * 2);
        const objs: Phaser.GameObjects.Graphics[] = [g];
        let land: Phaser.GameObjects.Graphics | null = null;
        if (leap) {
          land = this.gfx(D + 0.02);
          land.setPosition(to.x, to.y);
          objs.push(land);
        }
        const total = Math.max(life, leap ? Math.max(300, (len / Math.max(300, ev.speed ?? 1500)) * 1000 + 200) : 280);
        this.add(objs, total, (k) => {
          g.setAlpha(1 - k);
          if (land) {
            const kk = Math.min(1, Math.max(0, (k - 0.55) / 0.45));
            land.clear();
            if (kk > 0) land.lineStyle(5 - 3 * kk, fill, 1 - kk).strokeCircle(0, 0, 20 + 60 * kk).fillStyle(0xffffff, 0.5 * (1 - kk)).fillCircle(0, 0, 30 * (1 - kk));
          }
        });
        break;
      }
      case 'blink': {
        const tr = this.gfx(D);
        tr.lineStyle(3, stroke, 0.7);
        const bl = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        for (let i = 0; i < Math.floor(bl / 24); i++) {
          const t0 = (i * 24) / bl;
          tr.lineBetween(from.x + (to.x - from.x) * t0, from.y + (to.y - from.y) * t0, from.x + (to.x - from.x) * (t0 + 12 / bl), from.y + (to.y - from.y) * (t0 + 12 / bl));
        }
        for (let i = 1; i < 5; i++) tr.fillStyle(fill, 0.35 - i * 0.05).fillEllipse(from.x + ((to.x - from.x) * i) / 5, from.y + ((to.y - from.y) * i) / 5, 26, 13);
        this.add([tr], 360, (k) => tr.setAlpha(1 - k));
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
        this.fxDelay(ev, to, fill);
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
      case 'sonicBullet':
        this.fxSonicShot(D, from, to);
        return true;
      case 'stoneSkin':
        this.fxStoneRing(D, from, ev.radius ?? 300);
        return true;
      case 'slash':
        this.fxSlash(D, from, to, ev.radius ?? 250, ev.angleDeg ?? 100);
        return true;
      case 'arrowRain':
        this.fxArrowRain(D, to, ev.radius ?? 220);
        return true;
      case 'meteor':
        this.fxMeteorBlast(D, to, ev.radius ?? 250);
        return true;
      case 'bloodSlash':
        this.fxBloodSlash(D, from, to, ev.radius ?? 230, ev.angleDeg ?? 90);
        return true;
      case 'demonRoar':
        this.fxDemonRoar(D, from, ev.radius ?? 350);
        return true;
      case 'laserBlade':
        this.fxLaserBlade(D, from, to, ev.width ?? 50);
        return true;
      case 'overload':
        this.fxOverload(D, from, to);
        return true;
      case 'soulDrain':
        this.fxSoulDrain(D, from, to);
        return true;
      case 'boneBurst':
        this.fxBoneBurst(D, from, ev.radius ?? 200);
        return true;
      case 'lightBeam':
        this.fxHolyBeam(D, from, to, ev.width ?? 50, false);
        return true;
      case 'judgmentBeam':
        this.fxHolyBeam(D, from, to, ev.width ?? 90, true);
        return true;
      case 'holySeal':
        this.fxHolySeal(D, from, ev.radius ?? 500);
        return true;
      case 'grappleHook':
        this.fxHookLaunch(D, from, to);
        return true;
      case 'nightfall':
      case 'blizzard':
      case 'energyShield':
      case 'soulCurse':
      case 'trapSnare':
      case 'firewall':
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

  /** Rex 3 shot: long muzzle flame and a puff of powder smoke, like an old rifle. */
  private fxSonicShot(D: number, from: Vec2, to: Vec2): void {
    const ang = Math.atan2(to.y - from.y, to.x - from.x);
    const g = this.gfx(D + 0.2);
    g.setPosition(from.x, from.y - 20).setRotation(ang);
    this.add([g], 420, (k) => {
      g.clear();
      const o = 1 - k;
      g.fillStyle(0xf97316, 0.8 * o).fillTriangle(20, -18 * o, 20, 18 * o, 60 + 90 * k, 0);
      g.fillStyle(0xfef08a, o).fillTriangle(20, -10 * o, 20, 10 * o, 45 + 60 * k, 0);
      for (let i = 0; i < 6; i++) g.fillStyle(i % 2 ? 0xd6d3d1 : 0xa8a29e, 0.55 * o).fillCircle(26 + i * 9 + 30 * k, (i % 3 - 1) * (8 + 22 * k), 6 + 12 * k);
    });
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


  /** A consumed trap snaps shut: teal electric burst with chain links. */
  private fxTrapBurst(x: number, y: number, r: number): void {
    const g = this.gfx(DEPTH_GROUND + 0.6);
    g.setPosition(x, y);
    this.add([g], 520, (k) => {
      g.clear();
      g.fillStyle(0x2dd4bf, 0.35 * (1 - k)).fillCircle(0, 0, r * (0.6 + 0.6 * k));
      g.lineStyle(5 * (1 - k) + 1, 0xf0fdfa, 1 - k).strokeCircle(0, 0, r * (0.5 + 0.9 * k));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const d = r * (0.4 + k);
        g.lineStyle(3, 0x94a3b8, 1 - k).strokeRoundedRect(Math.cos(a) * d - 4, Math.sin(a) * d * 0.55 - 3, 8, 6, 2);
      }
    });
  }

  private shakeNear(c: Vec2, dist: number, ms: number, amp: number): void {
    const cam = this.scene.cameras.main;
    if (Math.hypot(c.x - (cam.scrollX + cam.width / 2), c.y - (cam.scrollY + cam.height / 2)) < dist) cam.shake(ms, amp);
  }

  /** Delay telegraph: danger disc, shrinking ring, a pie that fills up to the hit, seconds left, and the falling shot. */
  private fxDelay(ev: CastFxEvent, to: Vec2, fill: number): void {
    const r = ev.radius ?? 100;
    const total = Math.max(200, ev.durationMs ?? 1000);
    const skill = skillRefById(ev.skillId)?.skill;
    const th: FxTheme = themeFor(delayHitFx(skill), ev.skillId, fill);
    const base = this.gfx(DEPTH_GROUND + 0.1);
    base.setPosition(to.x, to.y);
    const ring = this.gfx(DEPTH_GROUND + 0.11);
    ring.setPosition(to.x, to.y);
    const fall = this.gfx(DEPTH_OVERLAY - 4);
    fall.setPosition(to.x, to.y);
    const label = this.scene.add.text(to.x, to.y, '', { fontFamily: 'monospace', fontSize: '18px', fontStyle: 'bold', color: '#ffffff', stroke: '#000000', strokeThickness: 5 }).setOrigin(0.5).setDepth(DEPTH_OVERLAY - 4);
    let shown = '';
    this.addObjs([base, ring, fall, label], total, (k) => {
      const flash = 0.5 + 0.5 * Math.sin(k * 26);
      base.clear();
      base.fillStyle(ENEMY_RED, 0.1 + 0.12 * k + 0.05 * flash).fillCircle(0, 0, r);
      base.fillStyle(th.main, 0.22 + 0.2 * k).beginPath().moveTo(0, 0).arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k, false).closePath().fillPath();
      base.lineStyle(3, ENEMY_RED, 0.9).strokeCircle(0, 0, r);
      ring.clear().lineStyle(4, th.accent, 1).strokeCircle(0, 0, r * (1.5 - 0.5 * k));
      const s = (((1 - k) * total) / 1000).toFixed(1);
      if (s !== shown) {
        shown = s;
        label.setText(s);
      }
      // The shot drops from the sky over the last 35%.
      fall.clear();
      if (k > 0.65) {
        const t = (k - 0.65) / 0.35;
        const y = -420 * (1 - t * t);
        fall.fillStyle(0x000000, 0.25 * t).fillEllipse(0, 0, r * 0.5 * t, r * 0.25 * t);
        fall.fillStyle(th.main, 0.4).fillCircle(0, y - 24, 26).fillCircle(-8, y - 50, 18);
        fall.fillStyle(th.main, 1).fillCircle(0, y, 22);
        fall.fillStyle(th.accent, 1).fillCircle(0, y, 11);
        fall.lineStyle(3, th.dark, 1).strokeCircle(0, y, 22);
      }
    });
  }

  /** Same as add() but for any game object (text) and with an explicit cleanup. */
  private addObjs(objs: Phaser.GameObjects.GameObject[], life: number, tick: (k: number) => void): void {
    this.live.push({ objs: objs as Phaser.GameObjects.Graphics[], born: this.scene.time.now, life, tick });
  }

  /** Aldric 1: three gold crescents sweeping across the cone. */
  private fxSlash(D: number, c: Vec2, to: Vec2, r: number, deg: number): void {
    const ang = Math.atan2(to.y - c.y, to.x - c.x);
    const half = Phaser.Math.DegToRad(deg) / 2;
    const g = this.gfx(D);
    g.setPosition(c.x, c.y);
    this.add([g], 320, (k) => {
      const sweep = Math.min(1, k * 2.6);
      const end = ang - half + half * 2 * sweep;
      g.clear();
      g.fillStyle(0xfacc15, 0.18 * (1 - k)).beginPath().moveTo(0, 0).arc(0, 0, r, ang - half, ang + half, false).closePath().fillPath();
      for (let i = 0; i < 3; i++) {
        const rr = r * (1 - i * 0.12);
        g.lineStyle(14 - i * 4, 0xfacc15, (0.55 - i * 0.12) * (1 - k * k)).beginPath().arc(0, 0, rr, Math.max(ang - half, end - 0.9), end, false).strokePath();
        g.lineStyle(4 - i, 0xffffff, 1 - k).beginPath().arc(0, 0, rr, Math.max(ang - half, end - 0.5), end, false).strokePath();
      }
    });
  }

  /** Elara 1: arrows pouring onto the target disc. */
  private fxArrowRain(D: number, c: Vec2, r: number): void {
    const g = this.gfx(D);
    g.setPosition(c.x, c.y);
    const rain = this.gfx(D + 0.02);
    rain.setPosition(c.x, c.y);
    this.add([g, rain], 800, (k) => {
      g.clear();
      g.fillStyle(0x4ade80, 0.16 * (1 - k * 0.5)).fillCircle(0, 0, r);
      g.lineStyle(3, 0x15803d, 0.9 * (1 - k * k)).strokeCircle(0, 0, r);
      g.lineStyle(2, 0xbbf7d0, 0.7 * (1 - k)).strokeCircle(0, 0, r * 0.6);
      rain.clear();
      for (let i = 0; i < 22; i++) {
        const a = i * 2.399;
        const d = r * Math.sqrt((i + 0.5) / 22) * 0.95;
        const ax = Math.cos(a) * d;
        const ay = Math.sin(a) * d * 0.9;
        const t = (k * 2.2 + (i % 7) / 7) % 1;
        const y = ay - 300 * (1 - t);
        if (t < 0.92) {
          rain.lineStyle(2, 0x92400e, 1).lineBetween(ax, y - 26, ax, y);
          rain.fillStyle(0xe5e7eb, 1).fillTriangle(ax - 3, y, ax + 3, y, ax, y + 8);
          rain.fillStyle(0x4ade80, 1).fillRect(ax - 2, y - 28, 4, 5);
        } else {
          rain.fillStyle(0xbbf7d0, 0.8).fillCircle(ax, ay, 4);
        }
      }
    });
  }

  /** Pyra 3 impact: crater, fire burst and shock ring. */
  private fxMeteorBlast(D: number, c: Vec2, r: number): void {
    const g = this.gfx(D);
    g.setPosition(c.x, c.y);
    this.add([g], 800, (k) => {
      g.clear();
      const e = Math.min(1, k * 4);
      g.fillStyle(0x1c1917, 0.55 * (1 - k * 0.6)).fillCircle(0, 0, r * 0.85);
      g.fillStyle(0xdc2626, 0.5 * (1 - k)).fillCircle(0, 0, r * (0.4 + 0.6 * e));
      g.fillStyle(0xfb923c, 0.7 * (1 - k)).fillCircle(0, 0, r * 0.6 * e);
      g.fillStyle(0xfef08a, 0.9 * (1 - k)).fillCircle(0, 0, r * 0.28 * (1 - k * 0.5));
      g.lineStyle(6 * (1 - k) + 1, 0xfde047, 1 - k).strokeCircle(0, 0, r * e);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        g.lineStyle(3, 0xf97316, 1 - k).lineBetween(Math.cos(a) * r * 0.5 * e, Math.sin(a) * r * 0.5 * e, Math.cos(a) * r * 0.95 * e, Math.sin(a) * r * 0.95 * e);
      }
    });
    this.shakeNear(c, 800, 240, 0.007);
  }

  /** Kharzul 1: red crescents across the cone; blood drops fly back to the caster (life steal). */
  private fxBloodSlash(D: number, c: Vec2, to: Vec2, r: number, deg: number): void {
    const ang = Math.atan2(to.y - c.y, to.x - c.x);
    const half = Phaser.Math.DegToRad(deg) / 2;
    const g = this.gfx(D);
    g.setPosition(c.x, c.y);
    this.add([g], 650, (k) => {
      g.clear();
      const sweep = Math.min(1, k * 4);
      const end = ang - half + half * 2 * sweep;
      const fade = Math.max(0, 1 - Math.max(0, k - 0.25) / 0.75);
      g.fillStyle(0x7f1d1d, 0.3 * fade).beginPath().moveTo(0, 0).arc(0, 0, r, ang - half, ang + half, false).closePath().fillPath();
      for (let i = 0; i < 3; i++) {
        const rr = r * (0.98 - i * 0.14);
        g.lineStyle(13 - i * 3, 0xb91c1c, 0.8 * fade).beginPath().arc(0, 0, rr, Math.max(ang - half, end - 1.1), end, false).strokePath();
        g.lineStyle(3, 0xfecaca, fade).beginPath().arc(0, 0, rr, Math.max(ang - half, end - 0.6), end, false).strokePath();
      }
      // Drops streaming toward the caster after the hit.
      if (k > 0.2) {
        const t = (k - 0.2) / 0.8;
        for (let i = 0; i < 9; i++) {
          const a = ang - half + (half * 2 * (i + 0.5)) / 9;
          const d0 = r * (0.5 + 0.4 * ((i * 5) % 3) / 2);
          const d = d0 * (1 - t * t);
          g.fillStyle(i % 2 ? 0xfb7185 : 0xdc2626, 1 - t * 0.4).fillCircle(Math.cos(a) * d, Math.sin(a) * d, 4 * (1 - t * 0.4));
        }
      }
    });
  }

  /** Kharzul 2: dark red shock rings, a horned skull rising over the caster, screen shake. */
  private fxDemonRoar(D: number, c: Vec2, r: number): void {
    const g = this.gfx(D);
    g.setPosition(c.x, c.y);
    const skull = this.gfx(DEPTH_OVERLAY - 4);
    skull.setPosition(c.x, c.y - 50);
    this.add([g, skull], 750, (k) => {
      g.clear();
      g.fillStyle(0x450a0a, 0.3 * (1 - k)).fillCircle(0, 0, r * Math.min(1, k * 2.5));
      for (let i = 0; i < 3; i++) {
        const kk = Math.min(1, Math.max(0, k * 1.7 - i * 0.2));
        if (kk <= 0) continue;
        g.lineStyle(7 - i * 2, i === 0 ? 0xfecaca : 0xdc2626, (1 - kk) * 0.95 + 0.05).strokeCircle(0, 0, r * kk);
      }
      g.lineStyle(3, 0x7f1d1d, 0.8 * (1 - k));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        g.lineBetween(Math.cos(a) * 30, Math.sin(a) * 30, Math.cos(a) * r * 0.8 * Math.min(1, k * 2.4), Math.sin(a) * r * 0.8 * Math.min(1, k * 2.4));
      }
      skull.clear().setAlpha(1 - k * k).setY(c.y - 50 - k * 30).setScale(1 + k * 0.4);
      skull.fillStyle(0xf5f5f4, 1).fillCircle(0, 0, 15).fillRect(-9, 8, 18, 8);
      skull.fillStyle(0x7f1d1d, 1).fillCircle(-6, -1, 4).fillCircle(6, -1, 4).fillRect(-1, 5, 2, 4);
      skull.fillStyle(0xdc2626, 1).fillTriangle(-14, -8, -20, -26, -6, -14).fillTriangle(14, -8, 20, -26, 6, -14);
      skull.lineStyle(2, 0x1c0a10, 1).strokeCircle(0, 0, 15);
    });
    this.shakeNear(c, 800, 260, 0.006);
  }

  /** Ion 1: thin neon blade that snaps along the lane and collapses. */
  private fxLaserBlade(D: number, from: Vec2, to: Vec2, w: number): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 600;
    const g = this.gfx(D);
    g.setPosition(from.x, from.y).setRotation(Math.atan2(dy, dx));
    this.add([g], 300, (k) => {
      const reach = Math.min(1, k * 6);
      const L = len * reach;
      g.clear();
      g.fillStyle(0x14b8a6, 0.2).fillRect(0, -w / 2, len, w);
      g.lineStyle(1, 0x5eead4, 0.6).lineBetween(0, -w / 2, len, -w / 2).lineBetween(0, w / 2, len, w / 2);
      g.fillStyle(0x14b8a6, 0.55).fillRect(0, -w * 0.18, L, w * 0.36);
      g.fillStyle(0xf0fdfa, 1).fillRect(0, -2, L, 4);
      g.fillStyle(0xf0fdfa, 1).fillTriangle(L, -w * 0.18, L, w * 0.18, L + 16, 0);
      for (let i = 0; i < 6; i++) g.fillStyle(0xccfbf1, 1 - k).fillRect(L - 10 - i * 22, (i % 2 ? -1 : 1) * (w * 0.28 + 4), 8, 2);
      g.setScale(1, 1 - k * 0.8).setAlpha(1 - k * k);
    });
  }

  /** Ion 3: electric tether from the caster and a lock-on reticle on the target. */
  private fxOverload(D: number, from: Vec2, to: Vec2): void {
    const g = this.gfx(DEPTH_OVERLAY - 5);
    this.add([g], 520, (k) => {
      g.clear();
      const seed = Math.floor(k * 18);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      for (let pass = 0; pass < 2; pass++) {
        g.lineStyle(pass ? 2 : 6, pass ? 0xfef9c3 : 0x06b6d4, (1 - k) * (pass ? 1 : 0.5));
        g.beginPath().moveTo(from.x, from.y - 16);
        for (let i = 1; i < 8; i++) {
          const t = i / 8;
          const j = (Math.sin(i * 12.9 + seed * 7.3) * 0.5) * 22;
          g.lineTo(from.x + dx * t + nx * j, from.y - 16 + dy * t + ny * j);
        }
        g.lineTo(to.x, to.y - 16).strokePath();
      }
      const a = k * 5;
      g.lineStyle(3, 0xfef08a, 1 - k * 0.5).strokeCircle(to.x, to.y - 16, 30 - 10 * k);
      for (let i = 0; i < 4; i++) {
        const aa = a + (i * Math.PI) / 2;
        g.lineBetween(to.x + Math.cos(aa) * 20, to.y - 16 + Math.sin(aa) * 20, to.x + Math.cos(aa) * 40, to.y - 16 + Math.sin(aa) * 40);
      }
    });
  }

  /** Mor'Ghul 1: green wisps pulled from the target into the caster. */
  private fxSoulDrain(D: number, from: Vec2, to: Vec2): void {
    const g = this.gfx(DEPTH_OVERLAY - 5);
    this.add([g], 650, (k) => {
      g.clear();
      const dx = from.x - to.x;
      const dy = from.y - to.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      g.lineStyle(3, 0x84cc16, 0.45 * (1 - k)).lineBetween(from.x, from.y - 16, to.x, to.y - 16);
      for (let i = 0; i < 9; i++) {
        const t = Math.min(1, Math.max(0, k * 1.5 - i * 0.06));
        if (t <= 0 || t >= 1) continue;
        const bend = Math.sin(t * Math.PI) * 26 * (i % 2 ? 1 : -1);
        const px = to.x + dx * t + nx * bend;
        const py = to.y - 16 + dy * t + ny * bend;
        g.fillStyle(0x84cc16, 0.4).fillCircle(px, py, 9 - t * 3);
        g.fillStyle(0xecfccb, 1).fillCircle(px, py, 4);
      }
      g.fillStyle(0x84cc16, 0.5 * (1 - k)).fillCircle(to.x, to.y - 16, 22 * (1 - k * 0.5));
      if (k > 0.55) g.lineStyle(3, 0xbef264, (1 - k) * 2).strokeCircle(from.x, from.y - 16, 12 + 40 * (k - 0.55));
    });
  }

  /** Mor'Ghul 2: bone spikes erupt in a ring while two skeletons rise at the caster. */
  private fxBoneBurst(D: number, c: Vec2, r: number): void {
    const g = this.gfx(D);
    g.setPosition(c.x, c.y);
    this.add([g], 800, (k) => {
      g.clear();
      const e = Math.min(1, k * 4);
      g.fillStyle(0x365314, 0.3 * (1 - k)).fillCircle(0, 0, r);
      g.lineStyle(4, 0xd6d3d1, 1 - k).strokeCircle(0, 0, r * e);
      g.lineStyle(2, 0xa3e635, 0.8 * (1 - k)).strokeCircle(0, 0, r * 0.62 * e);
      g.fillStyle(0xf5f5f4, 1 - k * 0.7);
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const l = 18 + (i % 3) * 8;
        const px = Math.cos(a) * r * 0.9 * e;
        const py = Math.sin(a) * r * 0.9 * e;
        g.fillTriangle(px + Math.cos(a + 1.57) * 5, py + Math.sin(a + 1.57) * 5 * 0.5, px - Math.cos(a + 1.57) * 5, py - Math.sin(a + 1.57) * 5 * 0.5, px, py - l * Math.min(1, k * 3));
      }
      for (let i = -1; i <= 1; i += 2) {
        const up = Math.min(1, k * 2.2);
        g.fillStyle(0xe7e5e4, 1 - k * k).fillCircle(i * 34, -up * 26 + 6, 9);
        g.fillStyle(0x1a2e05, 1 - k * k).fillRect(i * 34 - 5, -up * 26 + 3, 3, 4).fillRect(i * 34 + 2, -up * 26 + 3, 3, 4);
        g.lineStyle(3, 0xbef264, 0.7 * (1 - k)).strokeCircle(i * 34, 6, 14 + 20 * k);
      }
    });
  }

  /** Lumen 1 (and the big judgment): holy beam with sparkles; the judgment flashes the screen. */
  private fxHolyBeam(D: number, from: Vec2, to: Vec2, w: number, big: boolean): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 900;
    const g = this.gfx(D + 0.05);
    g.setPosition(from.x, from.y - 14).setRotation(Math.atan2(dy, dx));
    const life = big ? 1000 : 380;
    this.add([g], life, (k) => {
      g.clear();
      const open = big ? Math.min(1, k * 8) : 1;
      const cw = w * open * (1 - (big ? Math.max(0, k - 0.5) / 0.5 : k) * 0.7);
      g.fillStyle(0xfde047, big ? 0.35 : 0.3).fillRect(0, -cw, len, cw * 2);
      g.fillStyle(0xfff7ae, 0.7).fillRect(0, -cw * 0.55, len, cw * 1.1);
      g.fillStyle(0xffffff, 1).fillRect(0, -cw * 0.2, len, cw * 0.4);
      g.fillStyle(0xffffff, 1 - k).fillCircle(0, 0, w * (big ? 1.1 : 0.7));
      const n = Math.min(40, Math.floor(len / 70));
      for (let i = 0; i < n; i++) {
        const px = ((i * 70 + k * 400) % len);
        const py = (((i * 37) % 5) - 2) * (cw * 0.35);
        const sz = 5 + (i % 3) * 2;
        g.lineStyle(2, 0xffffff, 1 - k).lineBetween(px - sz, py, px + sz, py).lineBetween(px, py - sz, px, py + sz);
      }
      if (big) {
        g.lineStyle(3, 0xfde047, 0.8 * (1 - k));
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2 + k * 2;
          g.lineBetween(Math.cos(a) * 30, Math.sin(a) * 30, Math.cos(a) * (90 + 60 * k), Math.sin(a) * (90 + 60 * k));
        }
      }
    });
    if (big) {
      this.scene.cameras.main.flash(260, 255, 247, 174, true);
      this.shakeNear(from, 2000, 420, 0.008);
    }
  }

  /** Lumen 2: golden dome sweeping out to the allies' range, crosses orbiting the edge. */
  private fxHolySeal(D: number, c: Vec2, r: number): void {
    const g = this.gfx(D);
    g.setPosition(c.x, c.y);
    this.add([g], 850, (k) => {
      g.clear();
      const e = Math.min(1, k * 3);
      g.fillStyle(0xfde68a, 0.2 * (1 - k)).fillCircle(0, 0, r * e);
      g.lineStyle(5, 0xfbbf24, 1 - k).strokeCircle(0, 0, r * e);
      g.lineStyle(2, 0xffffff, 0.9 * (1 - k)).strokeCircle(0, 0, r * e * 0.93);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + k * 1.2;
        const px = Math.cos(a) * r * e;
        const py = Math.sin(a) * r * e * 0.9;
        g.lineStyle(3, 0xffffff, 1 - k).lineBetween(px - 7, py, px + 7, py).lineBetween(px, py - 7, px, py + 7);
      }
      // Rune circle around the caster.
      g.lineStyle(3, 0xfbbf24, 1 - k).strokeEllipse(0, 0, 90 + 40 * k, 45 + 20 * k);
      for (let i = 0; i < 6; i++) {
        const t = (k * 1.4 + i / 6) % 1;
        g.fillStyle(0xfff7ae, 1 - t).fillCircle((i - 2.5) * 22, -t * 70, 3);
      }
    });
  }

  /** Atlas-7 1 launch: a bright hook flash; the hook and chain are drawn by the projectile layer. */
  private fxHookLaunch(D: number, c: Vec2, to: Vec2): void {
    const g = this.gfx(D);
    g.setPosition(c.x, c.y - 14);
    const ang = Math.atan2(to.y - c.y, to.x - c.x);
    this.add([g], 240, (k) => {
      g.clear();
      g.lineStyle(4, 0x67e8f9, 1 - k).strokeCircle(0, 0, 10 + 24 * k);
      g.lineStyle(3, 0xe2e8f0, 1 - k).lineBetween(Math.cos(ang) * 14, Math.sin(ang) * 14, Math.cos(ang) * (40 + 40 * k), Math.sin(ang) * (40 + 40 * k));
    });
  }

  /** Atlas-7 3: overclocked charge, thruster flames, hit lane outline and a landing shockwave. */
  private fxMachineCharge(D: number, from: Vec2, to: Vec2, life: number, w: number): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const g = this.gfx(D);
    g.fillStyle(0x22d3ee, 0.16).beginPath().moveTo(from.x + nx * w / 2, from.y + ny * w / 2).lineTo(to.x + nx * w / 2, to.y + ny * w / 2).lineTo(to.x - nx * w / 2, to.y - ny * w / 2).lineTo(from.x - nx * w / 2, from.y - ny * w / 2).closePath().fillPath();
    g.lineStyle(3, 0x67e8f9, 0.9).lineBetween(from.x + nx * w / 2, from.y + ny * w / 2, to.x + nx * w / 2, to.y + ny * w / 2).lineBetween(from.x - nx * w / 2, from.y - ny * w / 2, to.x - nx * w / 2, to.y - ny * w / 2);
    g.lineStyle(10, 0xcffafe, 0.7).lineBetween(from.x, from.y, to.x, to.y);
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const px = from.x + dx * t;
      const py = from.y + dy * t;
      g.fillStyle(0xf97316, 0.8).fillTriangle(px - ux * 30 + nx * 8, py - uy * 30 + ny * 8, px - ux * 30 - nx * 8, py - uy * 30 - ny * 8, px - ux * 4, py - uy * 4);
      g.fillStyle(0xfef08a, 0.9).fillTriangle(px - ux * 16 + nx * 4, py - uy * 16 + ny * 4, px - ux * 16 - nx * 4, py - uy * 16 - ny * 4, px, py);
    }
    g.lineStyle(2, 0xffffff, 0.8);
    for (let i = -2; i <= 2; i++) g.lineBetween(from.x + nx * i * 14, from.y + ny * i * 14, from.x + nx * i * 14 + dx * 0.6, from.y + ny * i * 14 + dy * 0.6);
    const ring = this.gfx(D + 0.02);
    ring.setPosition(to.x, to.y);
    const total = Math.max(life + 250, 450);
    this.add([g, ring], total, (k) => {
      g.setAlpha(1 - k);
      const kk = Math.min(1, Math.max(0, (k - life / total) / (1 - life / total)));
      ring.clear();
      if (kk > 0) ring.lineStyle(6 - 4 * kk, 0x67e8f9, 1 - kk).strokeCircle(0, 0, 30 + 90 * kk).lineStyle(3, 0xffffff, 1 - kk).strokeCircle(0, 0, 20 + 60 * kk);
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

  /** Ion 2: the trap itself, lying in the middle of its ring. */
  private trapArt(): Phaser.GameObjects.Image | null {
    const key = artTexture(this.scene, 'ion', 'trap');
    return key ? this.scene.add.image(0, 0, key).setScale(artScale(RIGS.ion!.scale * 1.4)).setDepth(DEPTH_GROUND + 0.15) : null;
  }

  private drawZone(g: Phaser.GameObjects.Graphics, z: ZoneView, now: number): void {
    const { fill, stroke } = fxColors(z.ownerId);
    const team = z.team;
    const myTeam = frame.snap?.local?.team;
    const edge = myTeam && team !== myTeam ? ENEMY_RED : stroke;
    g.clear();
    if (paintZone(g, z, edge, now, fill, edge !== ENEMY_RED)) return;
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
        const wall = z.fx === 'firewall' && z.shape === 'rect' ? FireWall.create(this.scene, z, now) : null;
        it = { g: this.gfx(DEPTH_GROUND + 0.1), seen: true, z, born: now, last: now, wall, art: z.fx === 'trapSnare' ? this.trapArt() : null };
        if (!wall) this.drawZone(it.g, z, now);
        this.zones.set(z.id, it);
      }
      it.seen = true;
      it.z = z;
      if (it.wall) {
        it.wall.update(now, Math.min(1, Math.max(0, (z.endsAt - snap.timeMs) / ZONE_FADE_MS)));
        continue;
      }
      if (ANIMATED_ZONES.has(z.fx ?? '') && now - it.last > 66) {
        it.last = now;
        this.drawZone(it.g, z, now);
      }
      const left = z.endsAt - snap.timeMs;
      const fade = left < ZONE_FADE_MS ? Math.max(0, left / ZONE_FADE_MS) : 1;
      const pulse = 0.88 + 0.12 * Math.sin(now / 180);
      it.g.setPosition(Math.round(z.x), Math.round(z.y)).setRotation(z.shape === 'rect' ? z.angle : z.fx === 'blizzard' ? now / 3000 : 0).setAlpha(fade * (z.fx === 'nightfall' ? 1 : pulse));
      // Pop-in: new zones scale up quickly so the cast is noticed.
      const age = Math.min(1, (now - it.born) / 220);
      it.g.setScale(0.55 + 0.45 * age);
      it.art?.setPosition(Math.round(z.x), Math.round(z.y)).setAlpha(fade * age);
    }
    for (const [id, it] of this.zones) {
      if (!it.seen) {
        it.g.destroy();
        it.wall?.destroy();
        it.art?.destroy();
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
    for (const it of this.zones.values()) {
      it.g.destroy();
      it.wall?.destroy();
      it.art?.destroy();
    }
    this.live.length = 0;
    this.zones.clear();
  }
}
