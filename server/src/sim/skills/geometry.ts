/*
 * Shape hit tests used by skills, zones and skill projectiles. All in world px, unit circles.
 */
import { isBlockedAt, type CollisionGrid, type TargetFilter, type Team, type Vec2 } from '@rift/shared';
import type { SimUnit } from '../types';
import { matchesFilter } from '../units';
import type { World } from '../World';

/** Distance from point P to segment AB and the projection parameter t ∈ [0,1]. */
export function pointSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): { dist: number; t: number } {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  let t = len2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return { dist: Math.hypot(px - (ax + vx * t), py - (ay + vy * t)), t };
}

/** Free distance along `dir` from `from` before the center enters a wall (max `length`). */
export function rayToWall(grid: CollisionGrid, from: Vec2, dir: Vec2, length: number, step = 8): number {
  for (let s = step; s <= length; s += step) {
    if (isBlockedAt(grid, from.x + dir.x * s, from.y + dir.y * s)) return Math.max(0, s - step);
  }
  return length;
}

interface Hit {
  u: SimUnit;
  d: number;
}

function sorted(hits: Hit[]): SimUnit[] {
  hits.sort((a, b) => a.d - b.d);
  return hits.map((h) => h.u);
}

/** Units overlapping a circle, nearest first. */
export function unitsInCircle(world: World, casterId: string, team: Team | 'neutral', filter: TargetFilter, c: Vec2, radius: number): SimUnit[] {
  const hits: Hit[] = [];
  for (const u of world.allUnits()) {
    if (!matchesFilter(casterId, team, u, filter)) continue;
    const d = Math.hypot(u.x - c.x, u.y - c.y);
    if (d <= radius + u.radius) hits.push({ u, d });
  }
  return sorted(hits);
}

/** Units overlapping a cone (apex `c`, facing `dir`, full opening angleDeg), nearest first. */
export function unitsInCone(world: World, casterId: string, team: Team | 'neutral', filter: TargetFilter, c: Vec2, dir: Vec2, radius: number, angleDeg: number): SimUnit[] {
  const half = ((angleDeg / 2) * Math.PI) / 180;
  const base = Math.atan2(dir.y, dir.x);
  const hits: Hit[] = [];
  for (const u of world.allUnits()) {
    if (!matchesFilter(casterId, team, u, filter)) continue;
    const dx = u.x - c.x;
    const dy = u.y - c.y;
    const d = Math.hypot(dx, dy);
    if (d > radius + u.radius) continue;
    if (d > u.radius) {
      let diff = Math.abs(Math.atan2(dy, dx) - base);
      if (diff > Math.PI) diff = 2 * Math.PI - diff;
      // allow the unit's body to poke into the cone edge
      if (diff > half + Math.asin(Math.min(1, u.radius / d))) continue;
    }
    hits.push({ u, d });
  }
  return sorted(hits);
}

/** Units overlapping a thick segment from `a` along `dir` (length, width), nearest first. */
export function unitsInLine(world: World, casterId: string, team: Team | 'neutral', filter: TargetFilter, a: Vec2, dir: Vec2, length: number, width: number): SimUnit[] {
  const bx = a.x + dir.x * length;
  const by = a.y + dir.y * length;
  const hits: Hit[] = [];
  for (const u of world.allUnits()) {
    if (!matchesFilter(casterId, team, u, filter)) continue;
    const { dist, t } = pointSegment(u.x, u.y, a.x, a.y, bx, by);
    if (dist <= width / 2 + u.radius) hits.push({ u, d: t * length });
  }
  return sorted(hits);
}

/** Is a circle (x,y,r) overlapping a rect centered at c with the given angle (length axis) and size? */
export function circleInRect(x: number, y: number, r: number, c: Vec2, angle: number, length: number, width: number): boolean {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = x - c.x;
  const dy = y - c.y;
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const qx = Math.max(Math.abs(lx) - length / 2, 0);
  const qy = Math.max(Math.abs(ly) - width / 2, 0);
  return qx * qx + qy * qy <= r * r;
}
