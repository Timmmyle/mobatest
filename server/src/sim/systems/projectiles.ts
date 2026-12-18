/*
 * System 8 – projectiles (homing basic attacks for now). Each tick a projectile flies
 * speed × TICK_MS toward its target's current position (ignores walls, like LoL basic attacks).
 * On contact the damage is queued and the projectile stays one more sync at the impact point
 * (so clients interpolate it all the way to the target), then it is removed.
 * Target dead / gone → the projectile fizzles where it is.
 */
import { TICK_MS } from '@rift/shared';
import type { World } from '../World';

export function projectileSystem(world: World): void {
  for (const p of world.projectiles.values()) {
    if (p.done) {
      world.projectiles.delete(p.id);
      continue;
    }
    const target = world.heroes.get(p.targetId);
    if (!target || target.dead) {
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
      world.queueDamage({ sourceId: p.ownerId, targetId: target.id, amount: p.damage, damageType: p.damageType, isBasicAttack: true });
      continue;
    }
    p.x += (dx / dist) * step;
    p.y += (dy / dist) * step;
  }
}
