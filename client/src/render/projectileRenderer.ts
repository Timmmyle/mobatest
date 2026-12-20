import Phaser from 'phaser';
import type { Snapshot } from '../net';
import { projectilesOf, type ProjectileLike } from './frameState';
import { teamColor, shade } from './colors';
import { tallDepth } from './depth';
import { fxColors, isSkillFx } from './skillFx';
import { projectileFxName } from './fxLogic';

/** Height above the ground at which projectiles fly (world px). */
const FLY_H = 24;

/** Orb + trail drawn 24px above the ground with a small ground shadow. Pooled by projectile id. */
export class ProjectileLayer {
  private readonly items = new Map<string, { g: Phaser.GameObjects.Graphics; spin: Phaser.GameObjects.Graphics | null; rate: number; seen: boolean; chain?: Phaser.GameObjects.Graphics; ownerId?: string }>();

  constructor(private readonly scene: Phaser.Scene) {}

  /** Spinning skill projectiles (rock, dart): static shadow/trail in `g`, rotating body in a second graphics. */
  private createSpinner(p: ProjectileLike, name: string): { g: Phaser.GameObjects.Graphics; spin: Phaser.GameObjects.Graphics; rate: number } {
    const g = this.scene.add.graphics();
    const spin = this.scene.add.graphics();
    const dx = Math.cos(p.angle);
    const dy = Math.sin(p.angle);
    const rock = name === 'rockThrow';
    const nade = name === 'grenade';
    const r = rock ? 16 : nade ? 11 : 9;
    g.fillStyle(0x000000, 0.3).fillEllipse(0, 0, r * 1.6, r * 0.8);
    const trail = rock ? 0xa8a29e : nade ? 0x78716c : 0xc4b5fd;
    for (let i = 4; i >= 1; i--) {
      g.fillStyle(trail, 0.1 + (4 - i) * 0.05).fillCircle(-dx * i * r * 0.8, -FLY_H - dy * i * r * 0.8, r * (rock ? 0.8 : 0.35) * (1 - i * 0.14));
    }
    if (nade) {
      // Olive grenade with a pin and a hot spot.
      spin.fillStyle(0x4d5d2a, 1).fillCircle(0, 0, r);
      spin.lineStyle(2, 0x1a2e05, 1).strokeCircle(0, 0, r);
      spin.fillStyle(0x9ca3af, 1).fillRect(-3, -r - 4, 6, 5);
      spin.fillStyle(0xfb923c, 1).fillCircle(r * 0.35, -r * 0.3, 2.5);
    } else if (rock) {
      // Chunky irregular stone.
      const pts = [[-1, -0.3], [-0.5, -1], [0.5, -0.9], [1, -0.1], [0.6, 0.9], [-0.6, 0.8]].map(([a, b]) => new Phaser.Math.Vector2(a! * r, b! * r));
      spin.fillStyle(0x78716c, 1).fillPoints(pts, true);
      spin.lineStyle(2, 0x292524, 1).strokePoints(pts, true);
      spin.fillStyle(0xa8a29e, 1).fillCircle(-r * 0.25, -r * 0.3, r * 0.25);
    } else {
      // Four-point shuriken.
      const a = r * 1.3;
      const b = r * 0.35;
      const pts = [[0, -a], [b, -b], [a, 0], [b, b], [0, a], [-b, b], [-a, 0], [-b, -b]].map(([x, y]) => new Phaser.Math.Vector2(x!, y!));
      spin.fillStyle(0xe5e7eb, 1).fillPoints(pts, true);
      spin.lineStyle(2, 0x4c1d95, 1).strokePoints(pts, true);
      spin.fillStyle(0x4c1d95, 1).fillCircle(0, 0, 2);
    }
    return { g, spin, rate: rock ? 0.35 : nade ? 0.5 : 0.9 };
  }

  private create(p: ProjectileLike): Phaser.GameObjects.Graphics {
    const g = this.scene.add.graphics();
    if (p.fx === 'minion_ranged') {
      this.paintMinionBolt(g, p);
      return g;
    }
    if (p.fx === 'tower') {
      this.paintTowerBolt(g, p);
      return g;
    }
    const named = projectileFxName(p.fx);
    if (named === 'iceArrow' || named === 'javelin' || named === 'machineGun' || named === 'sacredArrow' || named === 'fireball' || named === 'grappleHook') {
      this.paintBolt(g, p, named);
      return g;
    }
    // Skill projectiles (fx = skill id): hero world color with the caster's stroke; basic attacks keep the team color.
    const skill = isSkillFx(p.fx);
    const fx = skill ? fxColors(p.ownerId) : null;
    const col = fx ? fx.fill : teamColor(p.team);
    const r = Math.max(5, skill ? Math.min(p.radius, 22) : p.radius);
    const dx = Math.cos(p.angle);
    const dy = Math.sin(p.angle);
    // Ground shadow.
    g.fillStyle(0x000000, 0.3);
    g.fillEllipse(0, 0, r * 1.6, r * 0.8);
    // Trail behind the orb (screen offset equals ground offset in this projection).
    for (let i = 4; i >= 1; i--) {
      g.fillStyle(col, 0.12 + (4 - i) * 0.05);
      g.fillCircle(-dx * i * r * 0.9, -FLY_H - dy * i * r * 0.9, r * (1 - i * 0.14));
    }
    g.fillStyle(shade(col, 0.8), 1);
    g.fillCircle(0, -FLY_H, r);
    g.fillStyle(0xffffff, 0.95);
    g.fillCircle(0, -FLY_H, r * 0.5);
    g.lineStyle(2, fx ? fx.stroke : col, 1);
    g.strokeCircle(0, -FLY_H, r);
    return g;
  }

  /** Oriented bolts: ice shard, javelin, machine-gun tracer. Drawn pointing along p.angle (g itself is not rotated). */
  private paintBolt(g: Phaser.GameObjects.Graphics, p: ProjectileLike, name: 'iceArrow' | 'javelin' | 'machineGun' | 'sacredArrow' | 'fireball' | 'grappleHook'): void {
    const dx = Math.cos(p.angle);
    const dy = Math.sin(p.angle);
    const nx = -dy;
    const ny = dx;
    const at = (a: number, b: number): Phaser.Math.Vector2 => new Phaser.Math.Vector2(dx * a + nx * b, -FLY_H + dy * a + ny * b);
    g.fillStyle(0x000000, 0.3).fillEllipse(0, 0, 14, 7);
    if (name === 'fireball') {
      // Flame orb with a licking tail.
      for (let i = 6; i >= 1; i--) g.fillStyle(i % 2 ? 0xdc2626 : 0xf97316, 0.12 + (6 - i) * 0.06).fillCircle(-dx * i * 9, -FLY_H - dy * i * 9, 13 - i * 1.4);
      g.fillStyle(0xf97316, 0.45).fillCircle(0, -FLY_H, 20);
      g.fillStyle(0xea580c, 1).fillCircle(0, -FLY_H, 14);
      g.fillStyle(0xfde047, 1).fillCircle(dx * 2, -FLY_H + dy * 2, 9);
      g.fillStyle(0xffffff, 1).fillCircle(dx * 3, -FLY_H + dy * 3, 4);
      g.lineStyle(2, 0x7c2d12, 1).strokeCircle(0, -FLY_H, 14);
    } else if (name === 'sacredArrow') {
      // Big glowing holy arrow with feathers and a sparkle trail.
      g.lineStyle(10, 0xbbf7d0, 0.25).lineBetween(-dx * 70, -FLY_H - dy * 70, dx * 20, -FLY_H + dy * 20);
      g.lineStyle(5, 0xfef9c3, 1).lineBetween(-dx * 44, -FLY_H - dy * 44, dx * 24, -FLY_H + dy * 24);
      g.fillStyle(0x86efac, 1).fillPoints([at(22, -11), at(48, 0), at(22, 11)], true);
      g.lineStyle(2, 0x166534, 1).strokePoints([at(22, -11), at(48, 0), at(22, 11)], true);
      g.fillStyle(0xffffff, 1).fillPoints([at(-44, 0), at(-56, -9), at(-46, 0), at(-56, 9)], true);
      g.fillStyle(0x4ade80, 1).fillPoints([at(-36, 0), at(-46, -8), at(-39, 0), at(-46, 8)], true);
      for (let i = 1; i <= 4; i++) g.fillStyle(0xdcfce7, 0.8 - i * 0.15).fillCircle(-dx * (50 + i * 14) + (i % 2 ? 4 : -4) * -dy, -FLY_H - dy * (50 + i * 14) + (i % 2 ? 4 : -4) * dx, 3);
    } else if (name === 'grappleHook') {
      // Steel claw hook (the chain to the owner is drawn per frame).
      g.fillStyle(0x94a3b8, 1).fillCircle(0, -FLY_H, 7);
      g.lineStyle(4, 0xcbd5e1, 1).lineBetween(0, -FLY_H, dx * 16, -FLY_H + dy * 16);
      g.fillStyle(0xe2e8f0, 1).fillPoints([at(14, -12), at(34, -3), at(16, -2)], true).fillPoints([at(14, 12), at(34, 3), at(16, 2)], true);
      g.lineStyle(2, 0x0f172a, 1).strokePoints([at(14, -12), at(34, -3), at(16, -2)], true).strokePoints([at(14, 12), at(34, 3), at(16, 2)], true);
      g.fillStyle(0x22d3ee, 1).fillCircle(0, -FLY_H, 3);
    } else if (name === 'machineGun') {
      g.lineStyle(3, 0xfbbf24, 0.5).lineBetween(-dx * 18, -FLY_H - dy * 18, 0, -FLY_H);
      g.lineStyle(2, 0xffffff, 1).lineBetween(-dx * 8, -FLY_H - dy * 8, dx * 4, -FLY_H + dy * 4);
      g.fillStyle(0xfde047, 1).fillCircle(dx * 4, -FLY_H + dy * 4, 2.5);
    } else if (name === 'javelin') {
      g.lineStyle(5, 0x92400e, 1).lineBetween(-dx * 30, -FLY_H - dy * 30, dx * 20, -FLY_H + dy * 20);
      g.fillStyle(0xe5e7eb, 1).fillPoints([at(18, -7), at(36, 0), at(18, 7)], true);
      g.lineStyle(2, 0x111827, 1).strokePoints([at(18, -7), at(36, 0), at(18, 7)], true);
      g.fillStyle(0xef4444, 1).fillPoints([at(-30, 0), at(-38, -6), at(-34, 0), at(-38, 6)], true);
      g.lineStyle(3, 0xbbf7d0, 0.35).lineBetween(-dx * 70, -FLY_H - dy * 70, -dx * 32, -FLY_H - dy * 32);
    } else {
      for (let i = 4; i >= 1; i--) g.fillStyle(0xbae6fd, 0.1 + (4 - i) * 0.06).fillCircle(-dx * i * 12, -FLY_H - dy * i * 12, 9 - i * 1.5);
      const pts = [at(-18, 0), at(-4, -9), at(24, 0), at(-4, 9)];
      g.fillStyle(0xa5f3fc, 1).fillPoints(pts, true);
      g.lineStyle(2, 0x0369a1, 1).strokePoints(pts, true);
      g.lineStyle(2, 0xffffff, 1).lineBetween(-dx * 10, -FLY_H - dy * 10, dx * 16, -FLY_H + dy * 16);
    }
  }

  /** Minion arrow: small team-colored dart with a short trail, no glow. */
  private paintMinionBolt(g: Phaser.GameObjects.Graphics, p: ProjectileLike): void {
    const col = teamColor(p.team);
    const h = FLY_H - 6;
    const dx = Math.cos(p.angle);
    const dy = Math.sin(p.angle);
    g.fillStyle(0x000000, 0.25).fillEllipse(0, 0, 7, 3.5);
    g.lineStyle(2, col, 0.5).lineBetween(-dx * 12, -h - dy * 12, 0, -h);
    g.fillStyle(shade(col, 0.8), 1).fillCircle(0, -h, 3);
    g.fillStyle(0xffffff, 1).fillCircle(0, -h, 1.4);
  }

  /** Tower shot: big glowing bolt with a long trail and a four-point star, clearly unlike hero orbs. */
  private paintTowerBolt(g: Phaser.GameObjects.Graphics, p: ProjectileLike): void {
    const col = teamColor(p.team);
    const r = 11;
    const h = FLY_H + 10;
    const dx = Math.cos(p.angle);
    const dy = Math.sin(p.angle);
    g.fillStyle(0x000000, 0.35).fillEllipse(0, 0, r * 2, r);
    for (let i = 7; i >= 1; i--) {
      g.fillStyle(col, 0.1 + (7 - i) * 0.04).fillCircle(-dx * i * 9, -h - dy * i * 9, r * (1 - i * 0.09));
    }
    g.fillStyle(col, 0.3).fillCircle(0, -h, r * 1.7);
    g.fillStyle(shade(col, 0.8), 1).fillCircle(0, -h, r);
    g.fillStyle(0xffffff, 1).fillCircle(0, -h, r * 0.55);
    g.lineStyle(3, 0xffffff, 0.9).strokeCircle(0, -h, r);
    const s = r * 1.9;
    g.lineStyle(2, 0xffffff, 0.85);
    g.lineBetween(-s, -h, s, -h).lineBetween(0, -h - s, 0, -h + s);
  }

  /** Chain links from the owner to the flying hook (screen y = world y; both ends held 24px up). */
  private drawChain(c: Phaser.GameObjects.Graphics, snap: Snapshot, ownerId: string, hx: number, hy: number, depth: number): void {
    c.clear().setDepth(depth - 0.1);
    const o = snap.heroes.find((h) => h.id === ownerId);
    if (!o) return;
    const ox = o.x;
    const oy = o.y - 20;
    const ex = hx;
    const ey = hy - FLY_H;
    const len = Math.hypot(ex - ox, ey - oy);
    const n = Math.min(40, Math.floor(len / 12));
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(1, n);
      c.fillStyle(i % 2 ? 0xe2e8f0 : 0x64748b, 1).fillRect(Math.round(ox + (ex - ox) * t) - 2, Math.round(oy + (ey - oy) * t) - 2, 5, 5);
    }
    c.lineStyle(2, 0x22d3ee, 0.4).lineBetween(ox, oy, ex, ey);
  }

  sync(snap: Snapshot): void {
    for (const it of this.items.values()) it.seen = false;
    for (const p of projectilesOf(snap)) {
      let it = this.items.get(p.id);
      if (!it) {
        const name = projectileFxName(p.fx);
        if (name === 'rockThrow' || name === 'dart' || name === 'grenade') {
          const sp = this.createSpinner(p, name);
          it = { g: sp.g, spin: sp.spin, rate: sp.rate, seen: true };
        } else {
          it = { g: this.create(p), spin: null, rate: 0, seen: true };
          if (name === 'grappleHook') {
            it.chain = this.scene.add.graphics();
            it.ownerId = p.ownerId;
          }
        }
        this.items.set(p.id, it);
      }
      it.seen = true;
      const y = Math.round(p.y);
      const d = tallDepth(y) + (p.fx === 'tower' ? 400 : 0);
      it.g.setPosition(Math.round(p.x), y).setDepth(d);
      if (it.chain) this.drawChain(it.chain, snap, it.ownerId ?? '', p.x, p.y, d);
      if (it.spin) it.spin.setPosition(Math.round(p.x), y - FLY_H).setDepth(d + 0.1).setRotation(this.scene.time.now * 0.001 * it.rate * 20);
    }
    for (const [id, it] of this.items) {
      if (!it.seen) {
        it.g.destroy();
        it.spin?.destroy();
        it.chain?.destroy();
        this.items.delete(id);
      }
    }
  }
}
