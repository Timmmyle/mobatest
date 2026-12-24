import Phaser from 'phaser';
import { TOWER_STATS } from '@rift/shared';
import type { EntityView, HeroView } from '../net';
import { teamColor } from './colors';
import { DEPTH_GROUND, DEPTH_OVERLAY, tallDepth } from './depth';
import type { MapView, Rect } from './mapRenderer';
import { envScale, envTexture } from './envArt';
import { specOf, structureFile } from './structures';

/** Show the tower range ring when the local hero is this close to an enemy tower (world px). */
export const RING_SHOW_DISTANCE = 750;
const DEFAULT_RANGE = 700;
const INVULN_BAR = 0x9ca3af;

/** Footprint box of a structure in world px: centered on (x, y), standing on foot line y + d/2. */
export function structureBox(e: EntityView): { x0: number; x1: number; y0: number; y1: number; footY: number } {
  const s = specOf(e.kind === 'nexus' ? 'nexus' : 'tower');
  const footY = e.y + s.d / 2;
  return { x0: e.x - s.w / 2, x1: e.x + s.w / 2, y0: footY - s.d - s.h, y1: footY, footY };
}

interface Item {
  img: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Graphics;
  occluder: Rect;
  occluding: boolean;
  dead: boolean | null;
  seen: boolean;
}

/**
 * Towers and nexus drawn from `units` (kind tower / nexus): drawn building, hp bar, ruin when dead,
 * shield mark when invulnerable, tower range ring + aim line toward the local hero. Bars/rings share two Graphics.
 */
export class StructureLayer {
  private readonly items = new Map<string, Item>();
  private readonly ground: Phaser.GameObjects.Graphics;
  private readonly over: Phaser.GameObjects.Graphics;

  constructor(private readonly scene: Phaser.Scene, private readonly view: MapView) {
    this.ground = scene.add.graphics().setDepth(DEPTH_GROUND + 0.5);
    this.over = scene.add.graphics().setDepth(DEPTH_OVERLAY - 2);
  }

  sync(units: readonly EntityView[], timeMs: number, myTeam: string | null, local: HeroView | null): void {
    const ground = this.ground;
    const over = this.over;
    ground.clear();
    over.clear();
    const now = this.scene.time.now;
    for (const it of this.items.values()) it.seen = false;

    for (const e of units) {
      if (e.kind !== 'tower' && e.kind !== 'nexus') continue;
      const team = e.team === 'neutral' ? 0x9ca3af : teamColor(e.team);
      const spec = specOf(e.kind);
      const box = structureBox(e);
      let it = this.items.get(e.id);
      if (!it) {
        const shadow = this.scene.add.graphics().setPosition(e.x, e.y).setDepth(DEPTH_GROUND);
        shadow.fillStyle(0x000000, 0.28);
        shadow.fillEllipse(spec.w * 0.12, spec.d * 0.15, spec.w * 1.25, spec.d * 1.05);
        const img = this.scene.add.image(e.x, box.footY, envTexture(this.scene, structureFile(e.kind, e.team, false)) ?? '').setOrigin(0.5, 1).setScale(envScale);
        img.setDepth(tallDepth(box.footY));
        it = { img, shadow, occluder: { x0: box.x0, x1: box.x1, y0: box.y0, y1: box.y1, footY: box.footY }, occluding: false, dead: null, seen: true };
        this.items.set(e.id, it);
      }
      it.seen = true;

      if (it.dead !== e.dead) {
        it.dead = e.dead;
        it.img.setTexture(envTexture(this.scene, structureFile(e.kind, e.team, e.dead)) ?? '').setOrigin(0.5, 1);
        it.shadow.setVisible(!e.dead);
        // The standing body hides the local hero silhouette; rubble does not.
        if (!e.dead && !it.occluding) {
          this.view.occluders.push(it.occluder);
          it.occluding = true;
        } else if (e.dead && it.occluding) {
          const i = this.view.occluders.indexOf(it.occluder);
          if (i >= 0) this.view.occluders.splice(i, 1);
          it.occluding = false;
        }
      }
      if (e.dead) continue;

      const invuln = e.invulnerable === true;
      it.img.setAlpha(1);

      // Hp bar above the roof.
      const bw = e.kind === 'nexus' ? 120 : 64;
      const bh = 8;
      const bx = Math.round(e.x - bw / 2);
      const by = Math.round(box.y0 - 22);
      over.fillStyle(0x000000, 0.8).fillRect(bx - 2, by - 2, bw + 4, bh + 4);
      const frac = e.maxHp > 0 ? Phaser.Math.Clamp(e.hp / e.maxHp, 0, 1) : 0;
      over.fillStyle(invuln ? INVULN_BAR : team, 1).fillRect(bx, by, Math.round(bw * frac), bh);
      over.fillStyle(0x000000, 0.5);
      for (let q = 1; q < 4; q++) over.fillRect(bx + Math.round((bw * q) / 4), by, 1, bh);

      if (invuln) {
        // Pulsing blue ring around the foot + shield badge left of the bar.
        const pulse = 0.45 + Math.sin(now / 260) * 0.2;
        ground.lineStyle(4, 0x7dd3fc, pulse).strokeEllipse(e.x, e.y, spec.w * 1.5, spec.d * 1.6);
        const sx = bx - 14;
        const sy = by + bh / 2;
        over.fillStyle(0x38bdf8, 1).fillPoints(
          [
            new Phaser.Math.Vector2(sx - 7, sy - 8), new Phaser.Math.Vector2(sx + 7, sy - 8), new Phaser.Math.Vector2(sx + 7, sy + 1),
            new Phaser.Math.Vector2(sx, sy + 9), new Phaser.Math.Vector2(sx - 7, sy + 1),
          ],
          true,
        );
        over.lineStyle(2, 0x0c4a6e, 1).strokePoints(
          [
            new Phaser.Math.Vector2(sx - 7, sy - 8), new Phaser.Math.Vector2(sx + 7, sy - 8), new Phaser.Math.Vector2(sx + 7, sy + 1),
            new Phaser.Math.Vector2(sx, sy + 9), new Phaser.Math.Vector2(sx - 7, sy + 1),
          ],
          true,
        );
      }

      // Range ring + aim line (enemy towers only, when the local hero is near).
      if (e.kind === 'tower' && local && !local.dead && e.team !== myTeam) {
        const range = TOWER_STATS[e.defId as keyof typeof TOWER_STATS]?.range ?? DEFAULT_RANGE;
        const dist = Math.hypot(local.x - e.x, local.y - e.y);
        if (dist <= RING_SHOW_DISTANCE) {
          const aimedAtMe = e.targetId !== undefined && e.targetId !== '' && e.targetId === local.id;
          if (aimedAtMe) {
            const pulse = 0.55 + Math.sin(now / 120) * 0.2;
            ground.fillStyle(0xef4444, 0.07).fillCircle(e.x, e.y, range);
            ground.lineStyle(3, 0xef4444, pulse).strokeCircle(e.x, e.y, range);
            const roofY = box.y0 + spec.d / 2;
            over.lineStyle(5, 0xef4444, 0.25).lineBetween(e.x, roofY, local.x, local.y - 16);
            over.lineStyle(2, 0xfca5a5, 0.9).lineBetween(e.x, roofY, local.x, local.y - 16);
          } else {
            ground.lineStyle(2, 0xffffff, 0.22).strokeCircle(e.x, e.y, range);
          }
        }
      }
    }

    for (const [id, it] of this.items) {
      if (!it.seen) {
        it.img.destroy();
        it.shadow.destroy();
        const i = this.view.occluders.indexOf(it.occluder);
        if (i >= 0) this.view.occluders.splice(i, 1);
        this.items.delete(id);
      }
    }
    void timeMs;
  }

  get count(): number {
    return this.items.size;
  }
}
