/*
 * System 9 – zones (SkillAction 'zone'). A zone lives `durationMs` at its anchor (+offset along dir),
 * optionally following the caster. Every server tick:
 *  - trap mode (`trigger`): inert until a unit matching trigger.filter overlaps it (after armMs); then
 *    every group's onEnter fires once for the units inside, and the zone disappears if `consume`;
 *  - onEnter: once per unit per group (also units inside at creation);
 *  - onTick: every tickMs (default 500, first tick tickMs after creation) to units inside;
 *  - whileInside: re-applied every tick with a 2-tick lifetime, so it drops ≤ 1 tick after leaving
 *    (durations in the effect are ignored); statuses/buffs are keyed per zone.
 * blocksProjectiles: skill and basic-attack projectiles of the blocked side touching the zone are destroyed.
 * onUnitDeath: handled by the damage system (zoneDeathTriggers).
 * Membership = unit circle overlaps the zone shape.
 */
import { TICK_MS, scalarAt, type SkillAction, type Team } from '@rift/shared';
import { applyEffects } from '../skills/effects';
import { circleInRect } from '../skills/geometry';
import { anchorPos, emitFx } from '../skills/runner';
import type { SimUnit, SimZone, SkillCtx } from '../types';
import { matchesFilter, matchesFilterAlive } from '../units';
import type { World } from '../World';

const DEFAULT_ZONE_TICK_MS = 500;

type ZoneAction = Extract<SkillAction, { kind: 'zone' }>;

function placeZone(world: World, z: SimZone): void {
  const a = z.action;
  const base = anchorPos(world, z.ctx, z.action.followCaster ? 'caster' : a.at);
  const off = a.offset ?? 0;
  z.x = base.x + z.ctx.dir.x * off;
  z.y = base.y + z.ctx.dir.y * off;
  if (a.followCaster) {
    const c = world.getUnit(z.ctx.casterId);
    if (c && a.offset) {
      // keep the shield in front of the caster's current facing
      z.x = c.x + Math.cos(c.facing) * off;
      z.y = c.y + Math.sin(c.facing) * off;
      z.angle = rectAngle(a, { x: Math.cos(c.facing), y: Math.sin(c.facing) });
    }
  }
}

function rectAngle(a: ZoneAction, dir: { x: number; y: number }): number {
  const along = Math.atan2(dir.y, dir.x);
  if (a.shape.type !== 'rect') return along;
  return a.shape.orientation === 'alongAim' ? along : along + Math.PI / 2;
}

export function spawnZone(world: World, a: ZoneAction, ctx: SkillCtx): SimZone {
  const now = world.timeMs;
  if (a.maxActive !== undefined && a.maxActive > 0) {
    const mine = [...world.zones.values()].filter((z) => z.ownerId === ctx.casterId && z.action === a);
    mine.sort((l, r) => l.createdAt - r.createdAt);
    while (mine.length >= a.maxActive) world.zones.delete(mine.shift()!.id);
  }
  const z: SimZone = {
    id: world.nextEntityIdFor('z'),
    ownerId: ctx.casterId,
    team: ctx.team,
    skillId: ctx.skillId,
    action: a,
    ctx,
    x: 0,
    y: 0,
    angle: rectAngle(a, ctx.dir),
    createdAt: now,
    endsAt: now + scalarAt(a.durationMs, ctx.rank),
    nextTickAt: now + (a.tickMs ?? DEFAULT_ZONE_TICK_MS),
    entered: new Set(),
    armed: !!a.trigger,
  };
  placeZone(world, z);
  world.zones.set(z.id, z);
  const shape = a.shape;
  emitFx(world, ctx, 'zone', {
    from: { x: z.x, y: z.y },
    to: { x: z.x, y: z.y },
    ...(shape.type === 'circle' ? { radius: shape.radius } : { width: shape.width }),
    durationMs: z.endsAt - now,
    ...(a.fx ? { fx: a.fx } : {}),
  });
  // units inside at creation get onEnter right away (non-trap zones)
  if (!z.armed) zoneTick(world, z, false);
  return z;
}

export function unitInZone(z: SimZone, x: number, y: number, r: number): boolean {
  const s = z.action.shape;
  if (s.type === 'circle') return Math.hypot(x - z.x, y - z.y) <= s.radius + r;
  return circleInRect(x, y, r, z, z.angle, s.length, s.width);
}

/** A zone blocking projectiles of `team` at (x, y). */
export function blockingZoneAt(world: World, team: Team | 'neutral', x: number, y: number, r: number): SimZone | undefined {
  for (const z of world.zones.values()) {
    const b = z.action.blocksProjectiles;
    if (!b || z.armed) continue;
    if (b === 'enemy' && z.team === team) continue;
    if (unitInZone(z, x, y, r)) return z;
  }
  return undefined;
}

function zoneTick(world: World, z: SimZone, allowTick: boolean): void {
  const a = z.action;
  const now = world.timeMs;
  const doTick = allowTick && now >= z.nextTickAt;
  if (doTick) z.nextTickAt += a.tickMs ?? DEFAULT_ZONE_TICK_MS;
  const inside: SimUnit[] = [];
  for (const u of world.allUnits()) if (!u.dead && unitInZone(z, u.x, u.y, u.radius)) inside.push(u);
  if (inside.length === 0) return;
  for (let gi = 0; gi < a.groups.length; gi++) {
    const g = a.groups[gi]!;
    for (const u of inside) {
      if (!matchesFilter(z.ownerId, z.team, u, g.filter)) continue;
      if (g.onEnter && g.onEnter.length) {
        const key = `${gi}:${u.id}`;
        if (!z.entered.has(key)) {
          z.entered.add(key);
          applyEffects(world, g.onEnter, z.ctx, u, { center: { x: z.x, y: z.y } });
        }
      }
      if (doTick && g.onTick) applyEffects(world, g.onTick, z.ctx, u, { center: { x: z.x, y: z.y } });
      if (g.whileInside) {
        applyEffects(world, g.whileInside, z.ctx, u, {
          center: { x: z.x, y: z.y },
          whileInsideKey: `zone:${z.id}`,
          whileInsideUntil: now + 2 * TICK_MS,
        });
      }
    }
  }
}

export function zoneSystem(world: World): void {
  if (world.zones.size === 0) return;
  const now = world.timeMs;
  for (const z of [...world.zones.values()]) {
    if (now >= z.endsAt) {
      world.zones.delete(z.id);
      continue;
    }
    const a = z.action;
    if (a.followCaster) {
      const c = world.getUnit(z.ownerId);
      if (!c || c.dead) {
        world.zones.delete(z.id);
        continue;
      }
      placeZone(world, z);
    }
    if (z.armed) {
      const trig = a.trigger!;
      if (now - z.createdAt < (trig.armMs ?? 0)) continue;
      let fired = false;
      for (const u of world.allUnits()) {
        if (!matchesFilter(z.ownerId, z.team, u, trig.filter) || !unitInZone(z, u.x, u.y, u.radius)) continue;
        fired = true;
        break;
      }
      if (!fired) continue;
      z.armed = false;
      emitFx(world, z.ctx, 'zoneTrigger', { from: { x: z.x, y: z.y }, to: { x: z.x, y: z.y } });
      zoneTick(world, z, false);
      if (trig.consume) {
        world.zones.delete(z.id);
        continue;
      }
      z.nextTickAt = now + (a.tickMs ?? DEFAULT_ZONE_TICK_MS);
      continue;
    }
    zoneTick(world, z, true);
  }
}

/** Zone onUnitDeath: effects (recipient = dead unit) of every zone containing the dead unit. */
export function zoneDeathTriggers(world: World, dead: SimUnit): void {
  for (const z of world.zones.values()) {
    const od = z.action.onUnitDeath;
    if (!od || z.armed) continue;
    if (!matchesFilterAlive(z.ownerId, z.team, dead, od.filter)) continue;
    if (!unitInZone(z, dead.x, dead.y, dead.radius)) continue;
    applyEffects(world, od.effects, z.ctx, dead, { center: { x: z.x, y: z.y } });
  }
}
