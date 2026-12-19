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
      case 'stoneSkin':
        return true; // drawn on the entity while the shield lasts
      default:
        return false;
    }
  }

  private drawZone(g: Phaser.GameObjects.Graphics, z: ZoneView): void {
    const { fill, stroke } = fxColors(z.ownerId);
    const team = z.team;
    const myTeam = frame.snap?.local?.team;
    const edge = myTeam && team !== myTeam ? ENEMY_RED : stroke;
    g.clear();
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
      it.g.setPosition(Math.round(z.x), Math.round(z.y)).setRotation(z.shape === 'rect' ? z.angle : 0).setAlpha(fade * pulse);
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
