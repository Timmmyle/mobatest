/*
 * System 12 – economy (T2.1 part): hero respawn and fountain heal.
 * M4: passive gold (progression.ts). Level-ups happen when XP is granted. Recall: M5.
 */
import { FOUNTAIN_HEAL_PCT_PER_SEC, TICK_MS } from '@rift/shared';
import { FOUNTAIN_RADIUS } from '../tuning';
import type { World } from '../World';
import { clearAttack } from './combat';
import { passiveGold } from './progression';

export function economySystem(world: World): void {
  const now = world.timeMs;
  passiveGold(world);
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
  }
}
