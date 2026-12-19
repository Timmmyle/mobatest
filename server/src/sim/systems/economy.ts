/*
 * System 12 – economy: passive gold (progression.ts), recall cancel / completion (recall.ts),
 * hero respawn, fountain heal and HP regeneration (Stats.hpRegen, HP/s; living heroes and summons,
 * never above maxHp, no heal event: the HP bar shows it). Level-ups happen when XP is granted.
 */
import { FOUNTAIN_HEAL_PCT_PER_SEC, FOUNTAIN_RADIUS, TICK_MS } from '@rift/shared';
import type { SimUnit } from '../types';
import type { World } from '../World';
import { clearAttack } from './combat';
import { passiveGold } from './progression';
import { recallSystem } from './recall';

export function economySystem(world: World): void {
  const now = world.timeMs;
  passiveGold(world);
  recallSystem(world);
  for (const hero of world.heroes.values()) {
    if (hero.dead) {
      if (now < hero.respawnAt) continue;
      const p = world.spawnPoint(hero.team, hero.spawnIndex, hero.radius);
      hero.dead = false;
      hero.hp = hero.stats.maxHp;
      hero.x = p.x;
      hero.y = p.y;
      hero.facing = world.spawnFacing(hero.team);
      hero.respawnAt = 0;
      hero.attackReadyAt = 0;
      clearAttack(hero);
      world.emit({ type: 'respawn', data: { unitId: hero.id, x: hero.x, y: hero.y } });
      continue;
    }
    const f = world.map.bases[hero.team].fountain;
    if (hero.hp < hero.stats.maxHp && Math.hypot(hero.x - f.x, hero.y - f.y) <= FOUNTAIN_RADIUS) {
      hero.hp = Math.min(hero.stats.maxHp, hero.hp + (hero.stats.maxHp * FOUNTAIN_HEAL_PCT_PER_SEC * TICK_MS) / 1000);
    }
    regen(hero);
  }
  for (const s of world.summons.values()) regen(s);
}

/** Stats.hpRegen per tick (alive only, capped at maxHp). */
function regen(u: SimUnit): void {
  const r = u.stats.hpRegen;
  if (!r || r <= 0 || u.dead || u.hp <= 0 || u.hp >= u.stats.maxHp) return;
  u.hp = Math.min(u.stats.maxHp, u.hp + (r * TICK_MS) / 1000);
}
