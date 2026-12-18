/*
 * System 1 – input. Validates client inputs on arrival (enqueueInput) and, each tick,
 * releases queued inputs into pendingMoves under a movement-time budget.
 *
 * Speed limit: every input is worth exactly INPUT_STEP_MS of movement. The budget refills
 * TICK_MS per tick and is capped at INPUT_BUDGET_CAP_MS, so a client sending inputs faster
 * than 20 Hz gains at most a short catch-up burst (network jitter), never a faster average speed.
 */
import { INPUT_STEP_MS, TICK_MS, normalizeMove, type Vec2 } from '@rift/shared';
import type { SimHero } from '../types';
import type { World } from '../World';

/** Max movement time stored while a client is starved (jitter catch-up). */
export const INPUT_BUDGET_CAP_MS = 200;
/** Max inputs waiting per hero; older ones are dropped beyond this. */
export const MAX_INPUT_QUEUE = 10;
const MAX_SEQ = 0xffffffff;

export type EnqueueResult = 'ok' | 'invalid' | 'stale' | 'unknownHero';

/** Validates a raw input payload and queues it. Never throws on bad data. */
export function enqueueInput(world: World, hero: SimHero, raw: unknown): EnqueueResult {
  if (!raw || typeof raw !== 'object') return 'invalid';
  const msg = raw as { seq?: unknown; move?: unknown; aim?: unknown };
  const seq = msg.seq;
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq <= 0 || seq > MAX_SEQ) return 'invalid';
  if (seq <= hero.lastQueuedSeq) return 'stale';
  hero.lastQueuedSeq = seq;
  const move = normalizeMove(msg.move);
  const aim = sanitizeAim(world, msg.aim, hero.aim);
  hero.inputQueue.push({ seq, move, aim });
  if (hero.inputQueue.length > MAX_INPUT_QUEUE) hero.inputQueue.splice(0, hero.inputQueue.length - MAX_INPUT_QUEUE);
  return 'ok';
}

function sanitizeAim(world: World, raw: unknown, fallback: Vec2): Vec2 {
  if (!raw || typeof raw !== 'object') return fallback;
  const { x, y } = raw as Vec2;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return fallback;
  return {
    x: Math.min(Math.max(x, 0), world.widthPx),
    y: Math.min(Math.max(y, 0), world.heightPx),
  };
}

export function inputSystem(world: World): void {
  for (const hero of world.heroes.values()) {
    hero.moveBudgetMs = Math.min(hero.moveBudgetMs + TICK_MS, INPUT_BUDGET_CAP_MS);
    while (hero.inputQueue.length > 0 && hero.moveBudgetMs >= INPUT_STEP_MS) {
      const input = hero.inputQueue.shift()!;
      hero.moveBudgetMs -= INPUT_STEP_MS;
      hero.move = input.move;
      hero.aim = input.aim;
      hero.lastInputSeq = input.seq;
      hero.pendingMoves.push(input.move);
    }
  }
}
