/*
 * System 2 – status. For every living unit:
 *  - expire statuses, shields, buffs; expire marks (fires `onExpire` with trackedDamagePct);
 *  - dot ticks (same key + same source refreshes instead of stacking);
 *  - terrain flags (bush / jungle tiles) and the onEnterBush hook;
 *  - onTick hooks;
 *  - taunt: forces the basic-attack lock on the taunter.
 */
import type { PassiveDef } from '@rift/shared';
import { applyEffects, computeValue, dealDamage } from '../skills/effects';
import { fireHooks, fireTickHooks } from '../skills/hooks';
import type { SimUnit } from '../types';
import { isHero, statusOf } from '../units';
import type { World } from '../World';

/** Tile char at a world position ('' outside). */
export function tileAt(world: World, x: number, y: number): string {
  const ts = world.map.tileSize;
  const row = world.map.tiles[Math.floor(y / ts)];
  return row?.[Math.floor(x / ts)] ?? '';
}

function expire(world: World, u: SimUnit): void {
  const now = world.timeMs;
  if (u.statuses.length) {
    const keep = u.statuses.filter((s) => s.endsAt > now);
    if (keep.length !== u.statuses.length) u.statuses = keep;
  }
  if (u.shields.length) {
    const keep = u.shields.filter((s) => s.endsAt > now && s.amount > 0);
    if (keep.length !== u.shields.length) u.shields = keep;
  }
  if (u.buffs.length) {
    const keep = u.buffs.filter((b) => b.endsAt > now);
    if (keep.length !== u.buffs.length) u.buffs = keep;
  }
  if (u.timedPassives.length) {
    for (const tp of u.timedPassives) if (tp.endsAt <= now) removeTimedPassive(u, tp.buffId);
  }
  if (u.marks.length) {
    const expired = u.marks.filter((m) => m.endsAt <= now);
    if (expired.length) {
      u.marks = u.marks.filter((m) => m.endsAt > now);
      for (const m of expired) {
        if (m.def.onExpire && m.def.onExpire.length) {
          applyEffects(world, m.def.onExpire, { ...m.ctx, source: 'passive' }, u, { tracked: m.tracked });
        }
      }
    }
  }
}

function tickDots(world: World, u: SimUnit): void {
  if (u.dots.length === 0) return;
  const now = world.timeMs;
  for (const d of u.dots) {
    while (d.nextAt <= now && d.nextAt <= d.endsAt && !u.dead) {
      d.nextAt += d.effect.tickMs;
      const src = world.getUnit(d.sourceId);
      const amount = computeValue(d.effect.amountPerTick, d.ctx.rank, src, u);
      dealDamage(world, src, u, amount, d.damageType, { basic: false, kind: 'dot', ctx: { ...d.ctx, source: 'passive' } });
    }
  }
  u.dots = u.dots.filter((d) => d.endsAt > now && d.nextAt <= d.endsAt);
}

export function statusSystem(world: World): void {
  for (const u of world.allUnits()) {
    if (u.dead) {
      if (u.statuses.length || u.shields.length || u.buffs.length || u.dots.length || u.marks.length || u.timedPassives.length) clearUnitEffects(u);
      continue;
    }
    expire(world, u);
    tickDots(world, u);
    // terrain
    const tile = tileAt(world, u.x, u.y);
    const bush = tile === '"';
    if (bush && !u.inBush) {
      u.inBush = true;
      if (u.hooks.length) fireHooks(world, u, 'onEnterBush', u);
    } else u.inBush = bush;
    u.inJungle = tile === ',';
    if (u.hooks.length) fireTickHooks(world, u);
    // taunt forces the attack lock
    if (isHero(u)) {
      const taunt = statusOf(u, 'taunt');
      if (taunt) {
        const src = world.getUnit(taunt.sourceId);
        if (src && !src.dead) {
          u.attackTargetId = src.id;
          u.chasing = true;
        }
      }
    }
  }
}

/** Death / respawn: everything temporary goes away (marks placed by others included). */
export function clearUnitEffects(u: SimUnit): void {
  for (const tp of [...u.timedPassives]) removeTimedPassive(u, tp.buffId);
  u.statuses = [];
  u.shields = [];
  u.buffs = [];
  u.dots = [];
  u.marks = [];
}

/** Grants a PassiveDef for `durationMs` (replaces the same buff). Hooks get sourceId = passive id. */
export function applyTimedPassive(world: World, u: SimUnit, buffId: string, passive: PassiveDef, durationMs: number): void {
  removeTimedPassive(u, buffId);
  u.timedPassives.push({ buffId, passive, endsAt: world.timeMs + durationMs });
  for (const hook of passive.hooks ?? []) {
    u.hooks.push({ hook, slot: 0, sourceId: passive.id, count: 0, readyAt: 0, nextTickAt: 0, lastCastId: -1 });
  }
}

export function removeTimedPassive(u: SimUnit, buffId: string): void {
  const tp = u.timedPassives.find((t) => t.buffId === buffId);
  if (!tp) return;
  u.timedPassives = u.timedPassives.filter((t) => t !== tp);
  if (tp.passive.hooks?.length) u.hooks = u.hooks.filter((h) => h.sourceId !== tp.passive.id || h.slot !== 0 || !tp.passive.hooks!.includes(h.hook));
}

