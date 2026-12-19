/*
 * Straight-line walking for AI-driven units (minions): wall sliding (moveCircle), structure
 * obstacles, and a tiny stuck escape (side-step at an angle for a moment when barely moving).
 * No pathfinding: lanes are wide and waypoints keep units on them.
 */
import { TICK_MS, moveCircle } from '@rift/shared';
import { pushOutOfObstacles } from '../obstacles';
import { SIDESTEP_MS, STUCK_CHECK_MS, STUCK_MIN_MOVE } from '../tuning';
import type { SimUnit } from '../types';
import type { World } from '../World';

export interface StuckState {
  stuckCheckAt: number;
  stuckX: number;
  stuckY: number;
  sidestepUntil: number;
  sidestepSign: number;
}

export function newStuckState(): StuckState {
  return { stuckCheckAt: -1, stuckX: 0, stuckY: 0, sidestepUntil: 0, sidestepSign: 1 };
}

const SIDESTEP_ANGLE = (70 * Math.PI) / 180;

/**
 * Moves `u` up to speed × TICK_MS toward (x, y), stopping `stopAt` px from it.
 * Returns true when (already) within `stopAt`.
 */
export function walkToward(world: World, u: SimUnit, x: number, y: number, stopAt: number, speed: number, stuck?: StuckState): boolean {
  const dx = x - u.x;
  const dy = y - u.y;
  const d = Math.hypot(dx, dy);
  if (d <= stopAt) return true;
  const now = world.timeMs;
  let dirX = dx / d;
  let dirY = dy / d;
  if (stuck) {
    // sample the position every STUCK_CHECK_MS while walking (stale sample = was not walking: restart)
    if (stuck.stuckCheckAt < 0 || now - stuck.stuckCheckAt > STUCK_CHECK_MS + 2 * TICK_MS) {
      stuck.stuckCheckAt = now;
      stuck.stuckX = u.x;
      stuck.stuckY = u.y;
    } else if (now - stuck.stuckCheckAt >= STUCK_CHECK_MS) {
      if (Math.hypot(u.x - stuck.stuckX, u.y - stuck.stuckY) < STUCK_MIN_MOVE && now >= stuck.sidestepUntil) {
        stuck.sidestepUntil = now + SIDESTEP_MS;
        stuck.sidestepSign = -stuck.sidestepSign;
      }
      stuck.stuckCheckAt = now;
      stuck.stuckX = u.x;
      stuck.stuckY = u.y;
    }
    if (now < stuck.sidestepUntil) {
      const a = SIDESTEP_ANGLE * stuck.sidestepSign;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const rx = dirX * c - dirY * s;
      const ry = dirX * s + dirY * c;
      dirX = rx;
      dirY = ry;
    }
  }
  const step = Math.min((speed * TICK_MS) / 1000, d - stopAt);
  let p = moveCircle(world.grid, u, dirX * step, dirY * step, u.radius);
  if (world.obstacles.length) p = pushOutOfObstacles(world.grid, p.x, p.y, u.radius, world.obstacles);
  if (p.x !== u.x || p.y !== u.y) u.lastMovedAt = now;
  u.x = p.x;
  u.y = p.y;
  u.facing = Math.atan2(dy, dx);
  return d - step <= stopAt + 1e-6;
}
