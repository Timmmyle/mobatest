/*
 * Forced / scripted movement: dash, leapToTarget, knockback, pull. Advanced by the movement system.
 * A unit has at most one motion; a new one replaces the old (old onDone(arrived=false)).
 */
import { TICK_MS, moveCircle, resolveCircle } from '@rift/shared';
import type { Motion, SimUnit } from '../types';
import { matchesFilter } from '../units';
import type { World } from '../World';
import { applyEffects } from './effects';
import { pointSegment } from './geometry';

export function setMotion(world: World, u: SimUnit, m: Motion): void {
  const old = u.motion;
  u.motion = m;
  if (old) old.onDone?.(world, false);
}

/** Ends the unit's motion (death, teleport). */
export function cancelMotion(world: World, u: SimUnit): void {
  const old = u.motion;
  if (!old) return;
  u.motion = null;
  old.onDone?.(world, false);
}

/** Moves a unit one tick along its motion. Returns true when it had a motion. */
export function stepMotion(world: World, u: SimUnit): boolean {
  const m = u.motion;
  if (!m) return false;
  if (m.followId) {
    const t = world.getUnit(m.followId);
    if (t && !t.dead) {
      m.tx = t.x;
      m.ty = t.y;
    }
  }
  const dx = m.tx - u.x;
  const dy = m.ty - u.y;
  const d = Math.hypot(dx, dy);
  const step = (m.speed * TICK_MS) / 1000;
  // leap: stop when touching the target
  let goal = d;
  if (m.followId) {
    const t = world.getUnit(m.followId);
    goal = Math.max(0, d - (t && !t.dead ? t.radius + u.radius : 0));
  }
  const move = Math.min(step, goal);
  const ox = u.x;
  const oy = u.y;
  let blocked = false;
  if (move > 0 && d > 1e-6) {
    const mx = (dx / d) * move;
    const my = (dy / d) * move;
    if (m.collide) {
      const p = moveCircle(world.grid, u, mx, my, u.radius);
      const moved = Math.hypot(p.x - ox, p.y - oy);
      if (moved < move * 0.5) blocked = true;
      u.x = p.x;
      u.y = p.y;
    } else {
      u.x += mx;
      u.y += my;
    }
    u.facing = m.kind === 'knockback' || m.kind === 'pull' ? u.facing : Math.atan2(dy, dx);
    u.lastMovedAt = world.timeMs;
  }
  // path hits
  let stop = false;
  if (m.filter && m.onHitAlongPath && m.ctx) {
    m.hitIds ??= new Set();
    for (const v of world.allUnits()) {
      if (v === u || m.hitIds.has(v.id)) continue;
      if (!matchesFilter(m.ctx.casterId, m.ctx.team, v, m.filter)) continue;
      const { dist } = pointSegment(v.x, v.y, ox, oy, u.x, u.y);
      if (dist > m.hitRadius + v.radius) continue;
      m.hitIds.add(v.id);
      applyEffects(world, m.onHitAlongPath, m.ctx, v, { center: { x: u.x, y: u.y } });
      if (m.stopOnHit) {
        stop = true;
        break;
      }
    }
  }
  const arrived = move >= goal - 1e-6;
  if (arrived || blocked || stop || world.timeMs + TICK_MS > m.maxEndsAt) {
    if (!m.collide) {
      const p = resolveCircle(world.grid, u.x, u.y, u.radius);
      u.x = p.x;
      u.y = p.y;
    }
    if (u.motion === m) u.motion = null;
    m.onDone?.(world, true);
  }
  return true;
}
