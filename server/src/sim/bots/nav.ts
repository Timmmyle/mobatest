/*
 * Polyline navigation for bots: a lane path is a list of points; positions are projected onto it as
 * a distance along the path ("progress" s). Moving toward a goal progress follows the path corners.
 */
import type { Vec2 } from '@rift/shared';

export interface NavPath {
  points: readonly Vec2[];
  /** Cumulative length at each point (cum[0] = 0). */
  cum: number[];
  length: number;
}

export function makePath(points: readonly Vec2[]): NavPath {
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    cum.push(cum[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  return { points, cum, length: cum[cum.length - 1] ?? 0 };
}

export interface Projection {
  /** Progress along the path. */
  s: number;
  /** Distance from the point to the path. */
  dist: number;
  /** Segment index (points[seg] → points[seg + 1]). */
  seg: number;
}

export function project(path: NavPath, x: number, y: number): Projection {
  const pts = path.points;
  if (pts.length < 2) {
    const p = pts[0];
    return { s: 0, dist: p ? Math.hypot(x - p.x, y - p.y) : 0, seg: 0 };
  }
  let best: Projection = { s: 0, dist: Infinity, seg: 0 };
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - a.x) * vx + (y - a.y) * vy) / len2)) : 0;
    const px = a.x + vx * t;
    const py = a.y + vy * t;
    const d = Math.hypot(x - px, y - py);
    if (d < best.dist) best = { s: path.cum[i]! + Math.sqrt(len2) * t, dist: d, seg: i };
  }
  return best;
}

/** Point at progress s (clamped). */
export function pointAt(path: NavPath, s: number): Vec2 {
  const pts = path.points;
  if (pts.length === 0) return { x: 0, y: 0 };
  if (s <= 0 || pts.length === 1) return pts[0]!;
  for (let i = 0; i < pts.length - 1; i++) {
    const end = path.cum[i + 1]!;
    if (s <= end) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const segLen = end - path.cum[i]!;
      const t = segLen > 0 ? (s - path.cum[i]!) / segLen : 0;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
  }
  return pts[pts.length - 1]!;
}

/** Corner reached within this distance → aim at the next one. */
const CORNER_REACH = 40;
/** Farther than this from the path → walk back to the projection first. */
const OFF_PATH = 160;

/**
 * Point to walk toward to go from (x, y) to progress `goal` along the path, or null when already
 * within `tolerance` of it.
 */
export function steerToward(path: NavPath, x: number, y: number, goal: number, tolerance: number): Vec2 | null {
  const g = Math.min(Math.max(goal, 0), path.length);
  const pr = project(path, x, y);
  const goalPt = pointAt(path, g);
  if (Math.abs(pr.s - g) <= tolerance && Math.hypot(goalPt.x - x, goalPt.y - y) <= tolerance + OFF_PATH) return null;
  if (pr.dist > OFF_PATH) return pointAt(path, pr.s + (g > pr.s ? 1 : -1) * Math.min(Math.abs(g - pr.s), 100));
  const pts = path.points;
  if (g > pr.s) {
    // forward: next corner after the current segment, unless the goal comes first
    for (let i = pr.seg + 1; i < pts.length; i++) {
      if (path.cum[i]! >= g) return goalPt;
      const c = pts[i]!;
      if (Math.hypot(c.x - x, c.y - y) > CORNER_REACH) return c;
    }
    return goalPt;
  }
  for (let i = pr.seg; i >= 0; i--) {
    if (path.cum[i]! <= g) return goalPt;
    const c = pts[i]!;
    if (Math.hypot(c.x - x, c.y - y) > CORNER_REACH) return c;
  }
  return goalPt;
}
