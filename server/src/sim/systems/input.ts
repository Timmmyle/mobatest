/*
 * System 1 – input. Validates client inputs on arrival (enqueueInput) and, each tick,
 * releases queued inputs into pendingMoves under a movement-time budget.
 *
 * Speed limit: every input is worth exactly INPUT_STEP_MS of movement. The budget refills
 * TICK_MS per tick and is capped at INPUT_BUDGET_CAP_MS, so a client sending inputs faster
 * than 20 Hz gains at most a short catch-up burst (network jitter), never a faster average speed.
 *
 * Attack commands (T2.1) are queued on arrival and applied at the start of the tick, so the
 * arrival order of network messages inside a tick never changes the simulation.
 */
import { INPUT_STEP_MS, TICK_MS, normalizeMove, type SkillSlot, type Vec2 } from '@rift/shared';
import { levelSkill } from '../skills/cast';
import { canMove } from '../units';
import type { QueuedCommand, SimHero } from '../types';
import type { World } from '../World';
import { applyAttackCommand, clearAttack } from './combat';
import { cancelRecall, startRecall } from './recall';
import { buyItem, sellItem } from './shop';

/** Max movement time stored while a client is starved (jitter catch-up). */
export const INPUT_BUDGET_CAP_MS = 200;
/** Max inputs waiting per hero; older ones are dropped beyond this. */
export const MAX_INPUT_QUEUE = 10;
/** Max attack/stopAttack commands waiting per hero (holding the mouse re-sends ~5/s). */
export const MAX_COMMAND_QUEUE = 8;
/** Max casts waiting per hero for the next tick. */
export const MAX_CAST_QUEUE = 4;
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
  const aim = sanitizePoint(world, msg.aim) ?? hero.aim;
  hero.inputQueue.push({ seq, move, aim });
  if (hero.inputQueue.length > MAX_INPUT_QUEUE) hero.inputQueue.splice(0, hero.inputQueue.length - MAX_INPUT_QUEUE);
  return 'ok';
}

/** Validates a raw `attack` payload (targetId and/or point) and queues it. */
export function enqueueAttack(world: World, hero: SimHero, raw: unknown): EnqueueResult {
  if (!raw || typeof raw !== 'object') return 'invalid';
  const msg = raw as { targetId?: unknown; point?: unknown };
  const cmd: { type: 'attack'; targetId?: string; point?: Vec2 } = { type: 'attack' };
  if (typeof msg.targetId === 'string' && msg.targetId.length > 0 && msg.targetId.length <= 64) cmd.targetId = msg.targetId;
  if (msg.point !== undefined) {
    const p = sanitizePoint(world, msg.point);
    if (p) cmd.point = p;
  }
  if (!cmd.targetId && !cmd.point) return 'invalid';
  pushCommand(hero, cmd);
  return 'ok';
}

function parseSlot(v: unknown): SkillSlot | null {
  return v === 1 || v === 2 || v === 3 ? v : null;
}

/** Validates a raw `cast` payload ({ slot, point, targetId? }) and queues it for the skills system. */
export function enqueueCast(world: World, hero: SimHero, raw: unknown): EnqueueResult {
  if (!raw || typeof raw !== 'object') return 'invalid';
  const msg = raw as { slot?: unknown; point?: unknown; targetId?: unknown };
  const slot = parseSlot(msg.slot);
  const point = sanitizePoint(world, msg.point);
  if (!slot || !point) return 'invalid';
  const cast: { slot: SkillSlot; point: Vec2; targetId?: string } = { slot, point };
  if (typeof msg.targetId === 'string' && msg.targetId.length > 0 && msg.targetId.length <= 64) cast.targetId = msg.targetId;
  hero.castQueue.push(cast);
  if (hero.castQueue.length > MAX_CAST_QUEUE) hero.castQueue.splice(0, hero.castQueue.length - MAX_CAST_QUEUE);
  return 'ok';
}

/** Validates a raw `levelSkill` payload ({ slot }) and queues it. */
export function enqueueLevelSkill(hero: SimHero, raw: unknown): EnqueueResult {
  const slot = parseSlot(raw && typeof raw === 'object' ? (raw as { slot?: unknown }).slot : undefined);
  if (!slot) return 'invalid';
  pushCommand(hero, { type: 'levelSkill', slot });
  return 'ok';
}

/** `recall` (B): no payload. */
export function enqueueRecall(hero: SimHero): EnqueueResult {
  pushCommand(hero, { type: 'recall' });
  return 'ok';
}

export function enqueueStopAttack(hero: SimHero): EnqueueResult {
  pushCommand(hero, { type: 'stopAttack' });
  return 'ok';
}

export function pushCommand(hero: SimHero, cmd: QueuedCommand): void {
  hero.commandQueue.push(cmd);
  if (hero.commandQueue.length > MAX_COMMAND_QUEUE) hero.commandQueue.splice(0, hero.commandQueue.length - MAX_COMMAND_QUEUE);
}

/** Finite point clamped into the map, or null. */
function sanitizePoint(world: World, raw: unknown): Vec2 | null {
  if (!raw || typeof raw !== 'object') return null;
  const { x, y } = raw as Vec2;
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: Math.min(Math.max(x, 0), world.widthPx),
    y: Math.min(Math.max(y, 0), world.heightPx),
  };
}

export function inputSystem(world: World): void {
  for (const hero of world.heroes.values()) {
    // Commands first: a WASD input released in the same tick still wins over auto-approach.
    for (const cmd of hero.commandQueue) {
      if (cmd.type === 'levelSkill') levelSkill(hero, cmd.slot);
      else if (cmd.type === 'buy') buyItem(world, hero, cmd.itemId);
      else if (cmd.type === 'sell') sellItem(world, hero, cmd.slot);
      else if (hero.dead) continue;
      else if (cmd.type === 'recall') startRecall(world, hero);
      else if (cmd.type === 'stopAttack') clearAttack(hero);
      else {
        cancelRecall(hero);
        applyAttackCommand(world, hero, cmd);
      }
    }
    hero.commandQueue.length = 0;
    hero.movedByInput = false;
    hero.pressedMove = false;
    const mobile = canMove(hero);

    hero.moveBudgetMs = Math.min(hero.moveBudgetMs + TICK_MS, INPUT_BUDGET_CAP_MS);
    while (hero.inputQueue.length > 0 && hero.moveBudgetMs >= INPUT_STEP_MS) {
      const input = hero.inputQueue.shift()!;
      hero.moveBudgetMs -= INPUT_STEP_MS;
      hero.move = input.move;
      hero.aim = input.aim;
      hero.lastInputSeq = input.seq;
      hero.pendingMoves.push(input.move);
      if (!hero.dead && (input.move.x !== 0 || input.move.y !== 0)) {
        hero.pressedMove = true;
        if (!mobile) continue;
        hero.movedByInput = true;
        // WASD cancels the auto-approach but keeps the locked target (attacks resume in range).
        hero.chasing = false;
      }
    }
  }
}
