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
 *  0. Forced / scripted motion first (dash, leap, knockback, pull – skills/motion.ts) for every unit;
 *     a unit with a motion ignores WASD and auto-approach.
 *  4. Structures (M4): living towers / nexus are circle obstacles. WASD steps push out of them right
 *     after each step (same pushOutOfObstacles as client prediction); a final pass resolves every
 *     other moving unit (motions, approach, separation).
 * Stun / root / taunt / cast time / rooted channel block WASD (units.canMove); taunt keeps auto-approach.
 */
import { INPUT_STEP_MS, TICK_MS, moveCircle, resolveCircle, stepMove } from '@rift/shared';
import { pushOutOfObstacles } from '../obstacles';
import { stepMotion } from '../skills/motion';
import type { SimHero } from '../types';
import { canApproach, canMove, hasStatus } from '../units';
import { SEPARATION_MAX_PUSH, SEPARATION_RATE } from '../tuning';
import type { World } from '../World';
import { edgeDistance, isAttackableBy } from './combat';

/** Stop this far inside attack range when auto-approaching (float safety). */
const APPROACH_SLACK = 0.5;

export function movementSystem(world: World): void {
  for (const s of world.summons.values()) if (s.motion && !s.dead) stepMotion(world, s);
  // minions / monsters can be knocked back or pulled too (structures never get a motion)
  for (const n of world.npcs.values()) if (n.motion && !n.dead) stepMotion(world, n);
  for (const hero of world.heroes.values()) {
    if (!hero.dead && !(hero.motion && stepMotion(world, hero))) {
      const ox = hero.x;
      const oy = hero.y;
      if (canMove(hero)) {
        for (const move of hero.pendingMoves) {
          let p = stepMove(world.grid, hero, move, hero.stats.moveSpeed, INPUT_STEP_MS, hero.radius);
          if (world.obstacles.length) p = pushOutOfObstacles(world.grid, p.x, p.y, hero.radius, world.obstacles);
          hero.x = p.x;
          hero.y = p.y;
          if (move.x !== 0 || move.y !== 0) hero.facing = Math.atan2(move.y, move.x);
        }
      }
      if ((!hero.movedByInput || hasStatus(hero, 'taunt')) && canApproach(hero)) approachTarget(world, hero);
      if (hero.x !== ox || hero.y !== oy) hero.lastMovedAt = world.timeMs;
    }
    hero.pendingMoves.length = 0;
  }
  separateHeroes(world);
  if (world.obstacles.length) resolveObstacles(world);
}

/** Pushes every living non-structure unit out of living structures. */
function resolveObstacles(world: World): void {
  const push = (u: { x: number; y: number; radius: number; dead: boolean }) => {
    if (u.dead) return;
    const p = pushOutOfObstacles(world.grid, u.x, u.y, u.radius, world.obstacles);
    u.x = p.x;
    u.y = p.y;
  };
  for (const h of world.heroes.values()) push(h);
  for (const s of world.summons.values()) push(s);
  for (const n of world.npcs.values()) if (!n.structure) push(n);
}

function approachTarget(world: World, hero: SimHero): void {
  if (!hero.chasing || !hero.attackTargetId || hero.windupEndsAt > 0) return;
  const target = world.getUnit(hero.attackTargetId);
  if (!isAttackableBy(world, hero, target)) return;
  const gap = edgeDistance(hero, target) - hero.stats.attackRange;
  if (gap <= 0) return;
  const dx = target.x - hero.x;
  const dy = target.y - hero.y;
  const d = Math.hypot(dx, dy);
  if (d <= 0) return;
  const step = Math.min((hero.stats.moveSpeed * TICK_MS) / 1000, gap + APPROACH_SLACK);
  let p = moveCircle(world.grid, hero, (dx / d) * step, (dy / d) * step, hero.radius);
  if (world.obstacles.length) p = pushOutOfObstacles(world.grid, p.x, p.y, hero.radius, world.obstacles);
  hero.x = p.x;
  hero.y = p.y;
  hero.facing = Math.atan2(dy, dx);
}

/** Pairwise soft push. Pushes are computed first and applied after, so order does not matter. */
function separateHeroes(world: World): void {
  const list: SimHero[] = [];
  for (const h of world.heroes.values()) if (!h.dead && !h.motion) list.push(h);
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
