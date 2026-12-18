/*
 * Pure hero movement shared by server (authoritative) and client (prediction).
 */
import type { Vec2 } from '../types/common';
import { moveCircle, type CollisionGrid } from './collision';

/** One input message moves the hero for exactly this long (= one server tick). */
export const INPUT_STEP_MS = 50;

/**
 * Sanitizes a WASD move vector from the network: non-finite → zero, otherwise
 * normalized to length 1 (or 0 when tiny). The server never trusts the client length.
 */
export function normalizeMove(v: unknown): Vec2 {
  if (!v || typeof v !== 'object') return { x: 0, y: 0 };
  const x = (v as Vec2).x;
  const y = (v as Vec2).y;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    return { x: 0, y: 0 };
  }
  const len = Math.sqrt(x * x + y * y);
  if (len < 1e-3) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

/**
 * Moves a hero for `dtMs` in direction `move` (unit vector or zero) at `speed` px/s,
 * with wall collision. Deterministic: same inputs → same output on server and client.
 */
export function stepMove(
  grid: CollisionGrid,
  pos: Vec2,
  move: Vec2,
  speed: number,
  dtMs: number,
  radius: number,
): Vec2 {
  if ((move.x === 0 && move.y === 0) || speed <= 0 || dtMs <= 0) return { x: pos.x, y: pos.y };
  const d = (speed * dtMs) / 1000;
  return moveCircle(grid, pos, move.x * d, move.y * d, radius);
}
