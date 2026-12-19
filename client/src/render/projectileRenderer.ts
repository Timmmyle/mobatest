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
  private readonly items = new Map<string, { g: Phaser.GameObjects.Graphics; spin: Phaser.GameObjects.Graphics | null; rate: number; seen: boolean }>();

  constructor(private readonly scene: Phaser.Scene) {}

  /** Spinning skill projectiles (rock, dart): static shadow/trail in `g`, rotating body in a second graphics. */
  private createSpinner(p: ProjectileLike, name: string): { g: Phaser.GameObjects.Graphics; spin: Phaser.GameObjects.Graphics; rate: number } {
    const g = this.scene.add.graphics();
    const spin = this.scene.add.graphics();
    const dx = Math.cos(p.angle);
    const dy = Math.sin(p.angle);
    const rock = name === 'rockThrow';
    const r = rock ? 16 : 9;
    g.fillStyle(0x000000, 0.3).fillEllipse(0, 0, r * 1.6, r * 0.8);
    const trail = rock ? 0xa8a29e : 0xc4b5fd;
    for (let i = 4; i >= 1; i--) {
      g.fillStyle(trail, 0.1 + (4 - i) * 0.05).fillCircle(-dx * i * r * 0.8, -FLY_H - dy * i * r * 0.8, r * (rock ? 0.8 : 0.35) * (1 - i * 0.14));
    }
    if (rock) {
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
    return { g, spin, rate: rock ? 0.35 : 0.9 };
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

  sync(snap: Snapshot): void {
    for (const it of this.items.values()) it.seen = false;
    for (const p of projectilesOf(snap)) {
      let it = this.items.get(p.id);
      if (!it) {
        const name = projectileFxName(p.fx);
        if (name === 'rockThrow' || name === 'dart') {
          const sp = this.createSpinner(p, name);
          it = { g: sp.g, spin: sp.spin, rate: sp.rate, seen: true };
        } else {
          it = { g: this.create(p), spin: null, rate: 0, seen: true };
        }
        this.items.set(p.id, it);
      }
      it.seen = true;
      const y = Math.round(p.y);
      const d = tallDepth(y) + (p.fx === 'tower' ? 400 : 0);
      it.g.setPosition(Math.round(p.x), y).setDepth(d);
      if (it.spin) it.spin.setPosition(Math.round(p.x), y - FLY_H).setDepth(d + 0.1).setRotation(this.scene.time.now * 0.001 * it.rate * 20);
    }
    for (const [id, it] of this.items) {
      if (!it.seen) {
        it.g.destroy();
        it.spin?.destroy();
        this.items.delete(id);
      }
    }
  }
}
