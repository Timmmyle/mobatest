/*
 * System 6 – movement. Applies the moves released by the input system, one INPUT_STEP_MS
 * step per input, with the same stepMove() the client uses for prediction.
 * (Later: dash / knockback / pull, soft unit separation.)
 */
import { INPUT_STEP_MS, stepMove } from '@rift/shared';
import type { World } from '../World';

export function movementSystem(world: World): void {
  for (const hero of world.heroes.values()) {
    if (hero.pendingMoves.length === 0) continue;
    if (!hero.dead) {
      for (const move of hero.pendingMoves) {
        const p = stepMove(world.grid, hero, move, hero.stats.moveSpeed, INPUT_STEP_MS, hero.radius);
        hero.x = p.x;
        hero.y = p.y;
        if (move.x !== 0 || move.y !== 0) hero.facing = Math.atan2(move.y, move.x);
      }
    }
    hero.pendingMoves.length = 0;
  }
}
