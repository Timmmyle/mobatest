/*
 * Skill projectiles (SkillAction 'projectile', part of system 8). Fly straight along ctx.dir:
 *  - hit units on the swept segment (each unit once), nearest first; stop on the first hit unless `pierce`;
 *  - stop at walls (unless stopAtWalls:false), at the map edge, at the end of `range`, or when a zone blocks them;
 *  - on stop: `explode` area at the stop point, onCaster (perHit), then `onEnd` actions with ctx.point = stop point.
 * Synced into MatchState.projectiles with fx = skill id (one extra sync at the stop point, like basic attacks).
 */
import { TICK_MS, isBlockedAt, type SkillAction } from '@rift/shared';
import { applyEffects } from '../skills/effects';
import { pointSegment, unitsInCircle } from '../skills/geometry';
import { anchorPos, cloneCtx, emitFx, startScript } from '../skills/runner';
import type { SimSkillShot, SimUnit, SkillCtx } from '../types';
import { matchesFilter } from '../units';
import type { World } from '../World';
import { blockingZoneAt } from './zones';

const WALL_STEP = 8;

export function spawnSkillShot(world: World, a: Extract<SkillAction, { kind: 'projectile' }>, ctx: SkillCtx): SimSkillShot {
  const from = anchorPos(world, ctx, a.from ?? 'caster');
  const shot: SimSkillShot = {
    id: world.nextEntityIdFor('s'),
    ownerId: ctx.casterId,
    team: ctx.team,
    action: a,
    ctx,
    x: from.x,
    y: from.y,
    dx: ctx.dir.x,
    dy: ctx.dir.y,
    travelled: 0,
    hitIds: new Set(),
    hits: 0,
    fx: ctx.skillId || a.fx || 'skill',
    skillId: ctx.skillId,
    done: false,
  };
  world.skillShots.set(shot.id, shot);
  emitFx(world, ctx, 'projectile', {
    from,
    to: { x: from.x + ctx.dir.x * a.range, y: from.y + ctx.dir.y * a.range },
    radius: a.radius,
    speed: a.speed,
    durationMs: (a.range / a.speed) * 1000,
    ...(a.fx ? { fx: a.fx } : {}),
  });
  return shot;
}

function maxHits(a: Extract<SkillAction, { kind: 'projectile' }>): number {
  if (a.pierce === true) return Infinity;
  if (typeof a.pierce === 'number') return a.pierce + 1;
  return 1;
}

export function skillShotSystem(world: World): void {
  for (const p of world.skillShots.values()) {
    if (p.done) {
      world.skillShots.delete(p.id);
      continue;
    }
    const a = p.action;
    let step = Math.min((a.speed * TICK_MS) / 1000, a.range - p.travelled);
    let endReason: 'range' | 'wall' | 'zone' | 'hit' | null = step <= 0 ? 'range' : null;
    // walls / blocking zones cut the segment
    if (!endReason) {
      for (let s = WALL_STEP; s < step + WALL_STEP; s += WALL_STEP) {
        const t = Math.min(s, step);
        const x = p.x + p.dx * t;
        const y = p.y + p.dy * t;
        if (a.stopAtWalls !== false && isBlockedAt(world.grid, x, y)) {
          step = Math.max(0, t - WALL_STEP);
          endReason = 'wall';
          break;
        }
        // a shot that ignores walls still ends at the map edge
        if (x < 0 || y < 0 || x > world.grid.cols * world.grid.tileSize || y > world.grid.rows * world.grid.tileSize) {
          step = t;
          endReason = 'range';
          break;
        }
        if (world.zones.size > 0 && blockingZoneAt(world, p.team, x, y, a.radius)) {
          step = t;
          endReason = 'zone';
          break;
        }
      }
    }
    const ax = p.x;
    const ay = p.y;
    const bx = p.x + p.dx * step;
    const by = p.y + p.dy * step;
    // units on the swept segment
    const cands: { u: SimUnit; t: number }[] = [];
    for (const u of world.allUnits()) {
      if (p.hitIds.has(u.id) || !matchesFilter(p.ctx.casterId, p.team, u, a.filter)) continue;
      const { dist, t } = pointSegment(u.x, u.y, ax, ay, bx, by);
      if (dist <= a.radius + u.radius) cands.push({ u, t });
    }
    let stopT = 1;
    if (cands.length > 0 && endReason !== 'zone') {
      cands.sort((l, r) => l.t - r.t);
      const limit = maxHits(a);
      for (const c of cands) {
        p.hitIds.add(c.u.id);
        p.hits++;
        applyEffects(world, a.onHit, p.ctx, c.u, { center: { x: c.u.x, y: c.u.y } });
        if (p.hits >= limit) {
          stopT = c.t;
          endReason = 'hit';
          break;
        }
      }
    }
    p.x = ax + (bx - ax) * stopT;
    p.y = ay + (by - ay) * stopT;
    p.travelled += step * stopT;
    if (!endReason && p.travelled >= a.range - 1e-6) endReason = 'range';
    if (endReason) endShot(world, p, endReason === 'zone');
  }
}

function endShot(world: World, p: SimSkillShot, destroyed: boolean): void {
  p.done = true;
  if (destroyed) return;
  const a = p.action;
  const c = { x: p.x, y: p.y };
  if (a.explode) {
    emitFx(world, p.ctx, 'circle', { from: c, to: c, radius: a.explode.radius, ...(a.fx ? { fx: a.fx } : {}) });
    for (const u of unitsInCircle(world, p.ctx.casterId, p.team, a.explode.filter, c, a.explode.radius)) {
      applyEffects(world, a.explode.onHit, p.ctx, u, { center: c });
    }
  }
  if (a.onCaster && a.onCaster.length) applyEffects(world, a.onCaster, p.ctx, world.getUnit(p.ctx.casterId), { perHit: p.hits, center: c });
  if (a.onEnd && a.onEnd.length) {
    const ctx = cloneCtx(p.ctx);
    ctx.point = c;
    startScript(world, a.onEnd, ctx);
  }
}

