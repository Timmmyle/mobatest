import Phaser from 'phaser';
import type { IndicatorDef, SkillSlot, Vec2 } from '@rift/shared';
import type { EntityView, HeroView, Snapshot } from '../net';
import { TEAM_COLOR } from './colors';
import { DEPTH_GROUND } from './depth';
import { defOf, skillOf } from './heroInfo';

const READY_COLOR_ALPHA = 0.22;
const RED = 0xef4444;
const FALLBACK: IndicatorDef = { shape: 'line', length: 600, width: 60 };

function rectPoints(x: number, y: number, ang: number, len: number, width: number): Phaser.Math.Vector2[] {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const hw = width / 2;
  const pt = (u: number, v: number) => new Phaser.Math.Vector2(x + c * u - s * v, y + s * u + c * v);
  return [pt(0, -hw), pt(len, -hw), pt(len, hw), pt(0, hw)];
}

function conePoints(x: number, y: number, ang: number, r: number, deg: number): Phaser.Math.Vector2[] {
  const half = Phaser.Math.DegToRad(deg) / 2;
  const pts = [new Phaser.Math.Vector2(x, y)];
  const steps = Math.max(4, Math.ceil(deg / 8));
  for (let i = 0; i <= steps; i++) {
    const a = ang - half + (half * 2 * i) / steps;
    pts.push(new Phaser.Math.Vector2(x + Math.cos(a) * r, y + Math.sin(a) * r));
  }
  return pts;
}

/** Flat ground indicator for hold-to-aim. World units 1:1 so circles stay circles in the 3/4 view. */
export class IndicatorLayer {
  private readonly g: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(DEPTH_GROUND + 0.6);
  }

  /** `slot` null hides it. `hover` = enemy under the cursor (unit skills). */
  update(snap: Snapshot, slot: SkillSlot | null, aim: Vec2, hover: EntityView | null): void {
    const g = this.g;
    g.clear();
    const me: HeroView | null = snap.local;
    if (!slot || !me || me.dead) return;
    const skill = skillOf(defOf(me), slot);
    const ind = skill?.indicator ?? FALLBACK;
    const rank = me.skillRanks?.[slot - 1] ?? 0;
    const cdEnd = me.cooldownEnds?.[slot - 1] ?? 0;
    const unavailable = rank <= 0 || cdEnd > snap.timeMs;
    const col = unavailable ? RED : me.team === 'red' || me.team === 'blue' ? TEAM_COLOR[me.team] : 0xffffff;
    const fillA = unavailable ? 0.28 : READY_COLOR_ALPHA;
    const ang = Math.atan2(aim.y - me.y, aim.x - me.x);
    const x = me.x;
    const y = me.y;
    const stroke = (a = 0.85): void => { g.lineStyle(2, col, a); };
    const fill = (): void => { g.fillStyle(col, fillA); };

    switch (ind.shape) {
      case 'line': {
        const pts = rectPoints(x, y, ang, ind.length, ind.width);
        fill(); g.fillPoints(pts, true);
        stroke(); g.strokePoints(pts, true);
        break;
      }
      case 'circle': {
        stroke(0.4); g.strokeCircle(x, y, ind.range);
        const d = Math.min(Math.hypot(aim.x - x, aim.y - y), ind.range);
        const px = x + Math.cos(ang) * d;
        const py = y + Math.sin(ang) * d;
        fill(); g.fillCircle(px, py, ind.radius);
        stroke(); g.strokeCircle(px, py, ind.radius);
        break;
      }
      case 'cone': {
        const pts = conePoints(x, y, ang, ind.radius, ind.angleDeg);
        fill(); g.fillPoints(pts, true);
        stroke(); g.strokePoints(pts, true);
        break;
      }
      case 'unit': {
        stroke(0.4); g.strokeCircle(x, y, ind.range);
        if (hover && Math.hypot(hover.x - x, hover.y - y) <= ind.range + 40) {
          g.lineStyle(3, col, 0.95);
          g.strokeEllipse(hover.x, hover.y, 56, 28);
        }
        break;
      }
      case 'self': {
        const r = ind.radius ?? 70;
        fill(); g.fillCircle(x, y, r);
        stroke(); g.strokeCircle(x, y, r);
        break;
      }
    }
  }

  destroy(): void {
    this.g.destroy();
  }
}
