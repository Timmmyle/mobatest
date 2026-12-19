/*
 * Skill script runner (ARCHITECTURE §6.1–6.3). A script runs its actions in order:
 *  - instant blocks (line, circle, cone, self, target, blink, zone, projectile launch, custom) run and continue;
 *  - delay pauses the script until `ms` elapsed (resumed by the skills system);
 *  - dash / leapToTarget pause until the caster arrives (resumed by the motion callback);
 *  - channel pauses until the channel completes; an interrupted channel aborts the script.
 * Nested lists (onArrive, onEnd, onTick, onComplete) start child scripts with a copy of the context.
 */
import {
  TICK_MS,
  circleHitsWall,
  findFreeSpot,
  type Anchor,
  type CastFxEvent,
  type EffectDef,
  type SkillAction,
  type Vec2,
} from '@rift/shared';
import { customActions } from '../custom';
import { spawnSkillShot } from '../systems/skillshots';
import { spawnZone } from '../systems/zones';
import type { SimHero, SimScript, SimUnit, SkillCtx } from '../types';
import { isHero, matchesFilter } from '../units';
import type { World } from '../World';
import { applyEffects } from './effects';
import { rayToWall, unitsInCircle, unitsInCone, unitsInLine } from './geometry';
import { setMotion } from './motion';

/** Max duration of a leap before it gives up (target kiting forever). */
const MAX_LEAP_MS = 2500;
/** A leap lands on the target when within this gap (edge to edge). */
const LEAP_LAND_SLACK = 30;

export function cloneCtx(ctx: SkillCtx): SkillCtx {
  return { ...ctx, dir: { ...ctx.dir }, point: { ...ctx.point } };
}

export function anchorPos(world: World, ctx: SkillCtx, at: Anchor | undefined): Vec2 {
  if (at === 'point') return { ...ctx.point };
  if (at === 'target') {
    const t = world.getUnit(ctx.targetId);
    return t ? { x: t.x, y: t.y } : { ...ctx.point };
  }
  const c = world.getUnit(ctx.casterId);
  return c ? { x: c.x, y: c.y } : { ...ctx.point };
}

/** Starts a script now; it keeps running from the skills system if it pauses. */
export function startScript(
  world: World,
  actions: readonly SkillAction[] | undefined,
  ctx: SkillCtx,
  onFinish?: SimScript['onFinish'],
): SimScript | null {
  if (!actions || actions.length === 0) {
    onFinish?.(world, true);
    return null;
  }
  const s: SimScript = {
    id: world.nextScriptId(),
    ctx,
    actions,
    index: 0,
    waitUntil: 0,
    blocked: false,
    done: false,
    ...(onFinish ? { onFinish } : {}),
  };
  runScript(world, s);
  if (!s.done) world.scripts.push(s);
  return s;
}

/** Runs a script until it pauses or ends. */
export function runScript(world: World, s: SimScript): void {
  let guard = 0;
  while (!s.done && !s.blocked && s.waitUntil <= world.timeMs) {
    if (s.index >= s.actions.length) {
      finishScript(world, s, true);
      return;
    }
    if (++guard > 256) {
      world.warnOnce('skill script exceeded 256 actions in one tick');
      finishScript(world, s, false);
      return;
    }
    execAction(world, s, s.actions[s.index++]!);
  }
}

export function finishScript(world: World, s: SimScript, completed: boolean): void {
  if (s.done) return;
  s.done = true;
  s.onFinish?.(world, completed);
}

function resume(world: World, s: SimScript): void {
  if (s.done) return;
  s.blocked = false;
  runScript(world, s);
}

type FxData = Omit<CastFxEvent, 'casterId' | 'skillId' | 'slot' | 'kind'>;

/** Emits a castFx event for a block (client draws a placeholder per kind/fx). */
export function emitFx(world: World, ctx: SkillCtx, kind: string, data: FxData): void {
  world.emit({ type: 'castFx', data: { casterId: ctx.casterId, skillId: ctx.skillId, slot: ctx.slot, kind, ...data } });
}

interface HitList {
  onHit: readonly EffectDef[];
  onCaster?: readonly EffectDef[];
  maxTargets?: number;
}

/** Applies onHit to each unit (nearest first, capped by maxTargets) then onCaster once (perHit). */
export function applyHits(world: World, ctx: SkillCtx, action: HitList, hits: SimUnit[], center: Vec2): void {
  const list = action.maxTargets !== undefined ? hits.slice(0, action.maxTargets) : hits;
  for (const u of list) applyEffects(world, action.onHit, ctx, u, { center });
  if (action.onCaster && action.onCaster.length) {
    applyEffects(world, action.onCaster, ctx, world.getUnit(ctx.casterId), { perHit: list.length, center });
  }
}

function execAction(world: World, s: SimScript, a: SkillAction): void {
  const ctx = s.ctx;
  const caster = world.getUnit(ctx.casterId);
  const fxOf = (fx?: string) => (fx ? { fx } : {});
  switch (a.kind) {
    case 'projectile':
      spawnSkillShot(world, a, cloneCtx(ctx));
      return;
    case 'line': {
      const from = anchorPos(world, ctx, a.from);
      const len = a.stopAtWalls === false ? a.length : rayToWall(world.grid, from, ctx.dir, a.length);
      const hits = unitsInLine(world, ctx.casterId, ctx.team, a.filter, from, ctx.dir, len, a.width);
      emitFx(world, ctx, 'line', { from, to: { x: from.x + ctx.dir.x * len, y: from.y + ctx.dir.y * len }, width: a.width, ...fxOf(a.fx) });
      applyHits(world, ctx, a, hits, from);
      return;
    }
    case 'circle': {
      const c = anchorPos(world, ctx, a.at);
      const hits = unitsInCircle(world, ctx.casterId, ctx.team, a.filter, c, a.radius);
      emitFx(world, ctx, 'circle', { from: c, to: c, radius: a.radius, ...fxOf(a.fx) });
      applyHits(world, ctx, a, hits, c);
      return;
    }
    case 'cone': {
      const c = anchorPos(world, ctx, 'caster');
      const hits = unitsInCone(world, ctx.casterId, ctx.team, a.filter, c, ctx.dir, a.radius, a.angleDeg);
      emitFx(world, ctx, 'cone', {
        from: c,
        to: { x: c.x + ctx.dir.x * a.radius, y: c.y + ctx.dir.y * a.radius },
        radius: a.radius,
        angleDeg: a.angleDeg,
        ...fxOf(a.fx),
      });
      applyHits(world, ctx, a, hits, c);
      return;
    }
    case 'self':
      if (caster && !caster.dead) applyEffects(world, a.effects, ctx, caster);
      return;
    case 'target': {
      const t = world.getUnit(ctx.targetId);
      if (!t || !matchesFilter(ctx.casterId, ctx.team, t, a.filter)) return;
      if (caster) emitFx(world, ctx, 'target', { from: { x: caster.x, y: caster.y }, to: { x: t.x, y: t.y }, ...fxOf(a.fx) });
      applyEffects(world, a.effects, ctx, t, { center: { x: t.x, y: t.y } });
      return;
    }
    case 'dash': {
      if (!caster || caster.dead) return;
      let tx: number;
      let ty: number;
      if (a.to === 'point') {
        tx = ctx.point.x;
        ty = ctx.point.y;
      } else {
        const sign = a.to === 'awayFromAim' ? -1 : 1;
        const d = a.distance ?? 0;
        tx = caster.x + ctx.dir.x * d * sign;
        ty = caster.y + ctx.dir.y * d * sign;
      }
      const len = Math.hypot(tx - caster.x, ty - caster.y);
      const travelMs = (len / Math.max(1, a.speed)) * 1000;
      emitFx(world, ctx, 'dash', { from: { x: caster.x, y: caster.y }, to: { x: tx, y: ty }, speed: a.speed, durationMs: travelMs });
      s.blocked = true;
      const onArrive = a.onArrive;
      setMotion(world, caster, {
        kind: 'dash',
        tx,
        ty,
        speed: a.speed,
        untargetable: !!a.untargetable,
        collide: true,
        ...(a.filter ? { filter: a.filter } : {}),
        ...(a.onHitAlongPath ? { onHitAlongPath: a.onHitAlongPath } : {}),
        ...(a.stopOnHit ? { stopOnHit: true } : {}),
        hitRadius: a.hitRadius ?? caster.radius,
        ctx,
        maxEndsAt: world.timeMs + travelMs + 2 * TICK_MS,
        onDone: (w, arrived) => {
          if (!arrived) {
            finishScript(w, s, false);
            return;
          }
          ctx.point = { x: caster.x, y: caster.y };
          if (onArrive) startScript(w, onArrive, cloneCtx(ctx));
          resume(w, s);
        },
      });
      return;
    }
    case 'blink': {
      if (!caster || caster.dead) return;
      const from = { x: caster.x, y: caster.y };
      let p: Vec2;
      if (a.to === 'behindTarget') {
        const t = world.getUnit(ctx.targetId);
        if (!t) return;
        const back = t.radius + caster.radius + 8;
        p = findFreeSpot(world.grid, t.x - Math.cos(t.facing) * back, t.y - Math.sin(t.facing) * back, caster.radius);
      } else {
        const toCursor = Math.hypot(ctx.point.x - caster.x, ctx.point.y - caster.y);
        let d = Math.min(a.distance, toCursor > 1 ? toCursor : a.distance);
        p = { x: caster.x + ctx.dir.x * d, y: caster.y + ctx.dir.y * d };
        while (d > 0 && circleHitsWall(world.grid, p.x, p.y, caster.radius)) {
          d = Math.max(0, d - 8);
          p = { x: caster.x + ctx.dir.x * d, y: caster.y + ctx.dir.y * d };
        }
        p = findFreeSpot(world.grid, p.x, p.y, caster.radius);
      }
      caster.x = p.x;
      caster.y = p.y;
      caster.lastMovedAt = world.timeMs;
      ctx.point = { ...p };
      emitFx(world, ctx, 'blink', { from, to: p });
      if (a.onArrive) startScript(world, a.onArrive, cloneCtx(ctx));
      return;
    }
    case 'leapToTarget': {
      const t = world.getUnit(ctx.targetId);
      if (!caster || caster.dead || !t || t.dead) return;
      emitFx(world, ctx, 'leapToTarget', { from: { x: caster.x, y: caster.y }, to: { x: t.x, y: t.y }, speed: a.speed });
      s.blocked = true;
      setMotion(world, caster, {
        kind: 'leap',
        tx: t.x,
        ty: t.y,
        followId: t.id,
        speed: a.speed,
        untargetable: a.untargetable !== false,
        collide: false,
        hitRadius: caster.radius,
        maxEndsAt: world.timeMs + MAX_LEAP_MS,
        onDone: (w, arrived) => {
          if (!arrived) {
            finishScript(w, s, false);
            return;
          }
          ctx.point = { x: caster.x, y: caster.y };
          const target = w.getUnit(ctx.targetId);
          const landed =
            !!target && !target.dead && Math.hypot(target.x - caster.x, target.y - caster.y) <= target.radius + caster.radius + LEAP_LAND_SLACK;
          if (landed) applyEffects(w, a.onLand, ctx, target, { center: { x: caster.x, y: caster.y } });
          if (a.landArea) {
            const c = { x: caster.x, y: caster.y };
            emitFx(w, ctx, 'circle', { from: c, to: c, radius: a.landArea.radius });
            const hits = unitsInCircle(w, ctx.casterId, ctx.team, a.landArea.filter, c, a.landArea.radius);
            for (const u of hits) applyEffects(w, a.landArea.onHit, ctx, u, { center: c });
          }
          resume(w, s);
        },
      });
      return;
    }
    case 'delay': {
      s.waitUntil = world.timeMs + a.ms;
      if (a.telegraph) {
        const c = anchorPos(world, ctx, a.telegraph.at);
        emitFx(world, ctx, 'delay', { from: c, to: c, radius: a.telegraph.radius, durationMs: a.ms });
      }
      return;
    }
    case 'channel': {
      if (!isHero(caster) || caster.dead) {
        finishScript(world, s, false);
        return;
      }
      s.blocked = true;
      const now = world.timeMs;
      caster.channel = { script: s, action: a, ctx, startedAt: now, endsAt: now + a.durationMs, nextTickAt: now };
      emitFx(world, ctx, 'channel', { from: { x: caster.x, y: caster.y }, durationMs: a.durationMs });
      processChannel(world, caster);
      return;
    }
    case 'zone':
      spawnZone(world, a, cloneCtx(ctx));
      return;
    case 'custom': {
      const fn = customActions[a.id];
      if (fn) fn(world, a, ctx);
      else world.warnOnce(`custom action '${a.id}' is not registered`);
      return;
    }
  }
}

/** Live aim, ticks and completion of a hero's channel (interrupts are checked by the skills system). */
export function processChannel(world: World, hero: SimHero): void {
  const ch = hero.channel;
  if (!ch) return;
  const a = ch.action;
  const now = world.timeMs;
  if (a.aim === 'live') {
    const dx = hero.aim.x - hero.x;
    const dy = hero.aim.y - hero.y;
    const d = Math.hypot(dx, dy);
    if (d > 1e-6) {
      ch.ctx.dir = { x: dx / d, y: dy / d };
      ch.ctx.point = { x: hero.aim.x, y: hero.aim.y };
      hero.facing = Math.atan2(dy, dx);
    }
  }
  const period = a.tickMs ?? (a.attackSpeedTicks ? 1000 / (Math.max(0.05, hero.stats.attackSpeed) * a.attackSpeedTicks) : 0);
  if (a.onTick && period > 0) {
    let n = 0;
    // ticks due before the end of this server tick
    while (ch.nextTickAt < now + TICK_MS && ch.nextTickAt < ch.endsAt && n++ < 20) {
      ch.nextTickAt += period;
      startScript(world, a.onTick, cloneCtx(ch.ctx));
      if (hero.channel !== ch) return;
    }
  }
  if (now + TICK_MS > ch.endsAt) {
    hero.channel = null;
    if (a.onComplete) startScript(world, a.onComplete, cloneCtx(ch.ctx));
    resume(world, ch.script);
  }
}

/** Ends a channel early (interrupt / death): onComplete skipped, the owning script aborted. */
export function interruptChannel(world: World, hero: SimHero): void {
  const ch = hero.channel;
  if (!ch) return;
  hero.channel = null;
  finishScript(world, ch.script, false);
}
