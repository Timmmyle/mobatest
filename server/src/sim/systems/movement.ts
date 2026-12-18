/*
 * System 6 – movement.
 *  1. WASD: applies the moves released by the input system, one INPUT_STEP_MS step per input,
 *     with the same stepMove() the client uses for prediction.
 *  2. Auto-approach (T2.1): a hero with a locked basic-attack target, no WASD this tick and the
 *     target out of range walks straight toward it (wall sliding, no pathfinding), stopping just
 *     inside attack range.
 *  3. Soft separation (T2.1): overlapping living heroes are pushed apart a fraction of the overlap
 *     per tick (not a hard collision; heroes can still squeeze past each other). Client prediction
 *     ignores this; reconciliation smooths the small correction.
 * (Later: dash / knockback / pull.)
 */
import { INPUT_STEP_MS, TICK_MS, moveCircle, resolveCircle, stepMove } from '@rift/shared';
import type { SimHero } from '../types';
import { SEPARATION_MAX_PUSH, SEPARATION_RATE } from '../tuning';
import type { World } from '../World';
import { edgeDistance, isAttackableBy } from './combat';

/** Stop this far inside attack range when auto-approaching (float safety). */
const APPROACH_SLACK = 0.5;

export function movementSystem(world: World): void {
  for (const hero of world.heroes.values()) {
    if (!hero.dead) {
      for (const move of hero.pendingMoves) {
        const p = stepMove(world.grid, hero, move, hero.stats.moveSpeed, INPUT_STEP_MS, hero.radius);
        hero.x = p.x;
        hero.y = p.y;
        if (move.x !== 0 || move.y !== 0) hero.facing = Math.atan2(move.y, move.x);
      }
      if (!hero.movedByInput) approachTarget(world, hero);
    }
    hero.pendingMoves.length = 0;
  }
  separateHeroes(world);
}

function approachTarget(world: World, hero: SimHero): void {
  if (!hero.chasing || !hero.attackTargetId || hero.windupEndsAt > 0) return;
  const target = world.heroes.get(hero.attackTargetId);
  if (!isAttackableBy(hero, target)) return;
  const gap = edgeDistance(hero, target) - hero.stats.attackRange;
  if (gap <= 0) return;
  const dx = target.x - hero.x;
  const dy = target.y - hero.y;
  const d = Math.hypot(dx, dy);
  if (d <= 0) return;
  const step = Math.min((hero.stats.moveSpeed * TICK_MS) / 1000, gap + APPROACH_SLACK);
  const p = moveCircle(world.grid, hero, (dx / d) * step, (dy / d) * step, hero.radius);
  hero.x = p.x;
  hero.y = p.y;
  hero.facing = Math.atan2(dy, dx);
}

/** Pairwise soft push. Pushes are computed first and applied after, so order does not matter. */
function separateHeroes(world: World): void {
  const list: SimHero[] = [];
  for (const h of world.heroes.values()) if (!h.dead) list.push(h);
  if (list.length < 2) return;
  const px = new Float64Array(list.length);
  const py = new Float64Array(list.length);
  let any = false;
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      const min = a.radius + b.radius;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      if (d > 1e-6) {
        dx /= d;
        dy /= d;
      } else {
        // exactly stacked: deterministic split along x (earlier hero goes left)
        dx = 1;
        dy = 0;
      }
      const push = Math.min(((min - d) * SEPARATION_RATE) / 2, SEPARATION_MAX_PUSH);
      px[i] -= dx * push;
      py[i] -= dy * push;
      px[j] += dx * push;
      py[j] += dy * push;
      any = true;
    }
  }
  if (!any) return;
  for (let i = 0; i < list.length; i++) {
    if (px[i] === 0 && py[i] === 0) continue;
    const h = list[i]!;
    const p = resolveCircle(world.grid, h.x + px[i]!, h.y + py[i]!, h.radius);
    h.x = p.x;
    h.y = p.y;
  }
}
