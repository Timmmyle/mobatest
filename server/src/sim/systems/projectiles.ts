/*
 * System 8 – projectiles. Homing basic attacks: each tick a projectile flies speed × TICK_MS toward
 * its target's current position (ignores walls, like LoL basic attacks).
 * On contact the damage is dealt (onBasicHit hooks fire) and the projectile stays one more sync at
 * the impact point (so clients interpolate it all the way to the target), then it is removed.
 * Target dead / gone / untargetable, or a zone with blocksProjectiles → the projectile fizzles.
 * Skill projectiles run right after (skillshots.ts).
 */
import { TICK_MS } from '@rift/shared';
import { dealDamage } from '../skills/effects';
import { isUntargetable } from '../units';
import type { World } from '../World';
import { skillShotSystem } from './skillshots';
import { blockingZoneAt } from './zones';

export function projectileSystem(world: World): void {
  for (const p of world.projectiles.values()) {
    if (p.done) {
      world.projectiles.delete(p.id);
      continue;
    }
    const target = world.getUnit(p.targetId);
    if (!target || target.dead || isUntargetable(target)) {
      p.done = true;
      continue;
    }
    const dx = target.x - p.x;
    const dy = target.y - p.y;
    const dist = Math.hypot(dx, dy);
    const step = (p.speed * TICK_MS) / 1000;
    if (dist > 0) p.angle = Math.atan2(dy, dx);
    if (dist - target.radius - p.radius <= step) {
      p.x = target.x;
      p.y = target.y;
      p.done = true;
      const owner = world.getUnit(p.ownerId);
      if (owner) dealDamage(world, owner, target, p.damage, p.damageType, p.kind ? { basic: false, kind: p.kind } : { basic: true, kind: 'basic' });
      else world.queueDamage({ sourceId: p.ownerId, targetId: target.id, amount: p.damage, damageType: p.damageType, isBasicAttack: !p.kind, ...(p.kind ? { kind: p.kind } : {}) });
      continue;
    }
    p.x += (dx / dist) * step;
    p.y += (dy / dist) * step;
    if (world.zones.size > 0 && blockingZoneAt(world, p.team, p.x, p.y, p.radius)) p.done = true;
  }
  skillShotSystem(world);
}
