/*
 * System 10 – damage + 11 – death.
 * All damage queued during the tick is applied here in queue order; deaths are resolved only
 * after every hit of the tick landed (two heroes can trade a lethal hit in the same tick).
 * Physical damage is reduced by armor, magic by magic resist (shared mitigate()); true is not.
 * Class trait (fighter): a basic attack heals the attacker 3% of its missing HP, applied after
 * all damage of the tick (so a hero dying this tick is not healed back).
 */
import { CLASS_TRAITS, mitigate, respawnTimeMs, type HeroClass } from '@rift/shared';
import type { SimHero } from '../types';
import { ASSIST_WINDOW_MS } from '../tuning';
import type { World } from '../World';
import { clearAttack } from './combat';

/** Fraction of missing HP a basic attack heals, per class trait (GAME_DESIGN §4). */
function basicAttackHealPct(heroClass: HeroClass): number {
  const trait = CLASS_TRAITS[heroClass] as { basicAttackHealMissingPct?: number };
  return trait.basicAttackHealMissingPct ?? 0;
}

export function damageSystem(world: World): void {
  const now = world.timeMs;
  const queue = world.pendingDamage;
  if (queue.length === 0) return;
  const killers = new Map<string, string>();
  const healers: SimHero[] = [];

  for (const d of queue) {
    const target = world.heroes.get(d.targetId);
    if (!target || target.dead) continue;
    const source = world.heroes.get(d.sourceId);
    const resist = d.damageType === 'physical' ? target.stats.armor : d.damageType === 'magic' ? target.stats.mr : 0;
    const amount = d.damageType === 'true' ? d.amount : mitigate(d.amount, resist);
    const wasAlive = target.hp > 0;
    target.hp -= amount;
    if (source && source.team !== target.team) target.damagedBy.set(source.id, now);
    if (wasAlive && target.hp <= 0) killers.set(target.id, d.sourceId);
    world.emit({
      type: 'damage',
      data: {
        sourceId: d.sourceId,
        targetId: target.id,
        amount,
        absorbed: 0,
        damageType: d.damageType,
        source: d.isBasicAttack ? 'basic' : 'skill',
        x: target.x,
        y: target.y,
      },
    });
    if (d.isBasicAttack && source && basicAttackHealPct(source.heroClass) > 0) healers.push(source);
  }
  queue.length = 0;

  for (const h of healers) {
    if (h.dead || h.hp <= 0) continue;
    const amount = (h.stats.maxHp - h.hp) * basicAttackHealPct(h.heroClass);
    if (amount <= 0) continue;
    h.hp = Math.min(h.stats.maxHp, h.hp + amount);
    if (amount >= 1) world.emit({ type: 'heal', data: { targetId: h.id, amount, x: h.x, y: h.y } });
  }

  for (const hero of world.heroes.values()) {
    if (!hero.dead && hero.hp <= 0) killHero(world, hero, killers.get(hero.id));
  }
}

function killHero(world: World, hero: SimHero, killerId: string | undefined): void {
  const now = world.timeMs;
  hero.dead = true;
  hero.hp = 0;
  hero.deaths++;
  hero.respawnAt = now + respawnTimeMs(hero.level);
  clearAttack(hero);
  hero.pendingMoves.length = 0;

  const killer = killerId ? world.heroes.get(killerId) : undefined;
  if (killer && killer.team !== hero.team) killer.kills++;
  const assistIds: string[] = [];
  for (const [id, at] of hero.damagedBy) {
    if (id === killerId || now - at > ASSIST_WINDOW_MS) continue;
    const ally = world.heroes.get(id);
    if (!ally || ally.team === hero.team) continue;
    ally.assists++;
    assistIds.push(id);
  }
  hero.damagedBy.clear();
  for (const other of world.heroes.values()) if (other.attackTargetId === hero.id) clearAttack(other);

  world.emit({
    type: 'death',
    data: {
      unitId: hero.id,
      unitKind: 'hero',
      ...(killerId ? { killerId } : {}),
      assistIds,
      respawnAt: hero.respawnAt,
    },
  });
}
