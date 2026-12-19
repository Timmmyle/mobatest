/*
 * Circular obstacles (living towers and nexus) on top of the tile walls.
 * Client copy of server/src/sim/obstacles.ts (prediction must push out exactly like the server): keep both in sync
 * (deterministic, list order = structure insertion order).
 */
import { resolveCircle, type CollisionGrid, type Vec2 } from '@rift/shared';

export interface CircleObstacle {
  x: number;
  y: number;
  r: number;
}

/**
 * Pushes a circle out of every obstacle it overlaps (one pass, in list order), then out of walls.
 * Returns the input position unchanged when nothing overlaps.
 */
export function pushOutOfObstacles(grid: CollisionGrid, x: number, y: number, radius: number, obstacles: readonly CircleObstacle[]): Vec2 {
  let moved = false;
  for (const o of obstacles) {
    const dx = x - o.x;
    const dy = y - o.y;
    const min = radius + o.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= min * min) continue;
    const d = Math.sqrt(d2);
    if (d > 1e-6) {
      x = o.x + (dx / d) * min;
      y = o.y + (dy / d) * min;
    } else {
      y = o.y + min;
    }
    moved = true;
  }
  if (!moved) return { x, y };
  return resolveCircle(grid, x, y, radius);
}
