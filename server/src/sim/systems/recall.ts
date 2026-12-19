/*
 * Recall (B, GAME_DESIGN §3): RECALL_MS channel, then the hero is moved to its fountain spawn point.
 *
 * Start (input system, `recall` command): alive, not already recalling, not under hard CC / silence /
 * taunt, not casting / channeling / dashing. Starting drops the basic-attack lock (and windup).
 * Cancelled (checked in the economy step, before completion) by: WASD pressed, taking damage
 * (shield hits too), starting a basic attack, casting a skill (cast.ts cancels it on success),
 * a forced or scripted motion, crowd control (INTERRUPT_CC), death, an `attack` command.
 * Synced as HeroState.recallStartAt / recallEndsAt (0 / 0 = not recalling) for the channel bar.
 */
import { RECALL_MS, TICK_MS } from '@rift/shared';
import { cancelMotion } from '../skills/motion';
import type { SimHero } from '../types';
import { INTERRUPT_CC, hasAnyStatus } from '../units';
import type { World } from '../World';
import { clearAttack } from './combat';

/** Can a recall start now? */
export function canRecall(hero: SimHero): boolean {
  if (hero.dead || hero.recall) return false;
  if (hero.motion || hero.casting || hero.channel) return false;
  return !hasAnyStatus(hero, INTERRUPT_CC);
}

/** Starts the channel (input system). Returns true when started. */
export function startRecall(world: World, hero: SimHero): boolean {
  if (!canRecall(hero)) return false;
  clearAttack(hero);
  hero.recall = { startedAt: world.timeMs, endsAt: world.timeMs + RECALL_MS };
  return true;
}

export function cancelRecall(hero: SimHero): void {
  hero.recall = null;
}

/** Economy step: cancel or complete running recalls. */
export function recallSystem(world: World): void {
  const now = world.timeMs;
  for (const hero of world.heroes.values()) {
    const r = hero.recall;
    if (!r) continue;
    const interrupted =
      hero.dead ||
      hero.pressedMove ||
      hero.lastDamagedAt >= r.startedAt ||
      hero.windupStart >= 0 ||
      hero.attackingAt > r.startedAt ||
      !!hero.casting ||
      !!hero.channel ||
      !!hero.motion ||
      hasAnyStatus(hero, INTERRUPT_CC);
    if (interrupted) {
      hero.recall = null;
      continue;
    }
    // completes at the end of the tick that reaches endsAt
    if (now + TICK_MS < r.endsAt) continue;
    hero.recall = null;
    cancelMotion(world, hero);
    clearAttack(hero);
    const p = world.spawnPoint(hero.team, hero.spawnIndex, hero.radius);
    hero.x = p.x;
    hero.y = p.y;
    hero.facing = world.spawnFacing(hero.team);
    hero.pendingMoves.length = 0;
  }
}
