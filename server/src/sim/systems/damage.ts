/*
 * System 10 – damage + 11 – death.
 * All damage queued during the tick is applied here in queue order; deaths are resolved only
 * after every hit of the round landed (two heroes can trade a lethal hit in the same tick).
 * Per hit: untargetable or invulnerable (structure protection, monster walking home) → ignored; mitigate (physical → armor, magic → mr, true → none) →
 * shields (soonest-expiring first) → HP → `undying` keeps HP ≥ 1 → trackDamage marks → onDamaged hooks.
 * Effects fired here (onDamaged, onKill, zone onUnitDeath, onUnitDeathNearby) may queue more
 * damage: it is applied in a following round of the same tick (bounded).
 * Class trait (fighter): a basic attack heals the attacker 3% of its missing HP, applied after
 * the round's damage (so a hero dying this tick is not healed back).
 */
import { CLASS_TRAITS, HERO_KILL_GOLD, MULTI_KILL_WINDOW_MS, mitigate, respawnTimeMs, type HeroClass } from '@rift/shared';
import { interruptHero } from '../skills/cast';
import { healUnit } from '../skills/effects';
import { fireDeathNearby, fireHooks } from '../skills/hooks';
import { cancelMotion } from '../skills/motion';
import type { SimHero, SimNpc, SimSummon, SimUnit } from '../types';
import { ASSIST_GOLD_SHARE, ASSIST_WINDOW_MS } from '../tuning';
import { hasStatus, isHero, isUntargetable } from '../units';
import type { World } from '../World';
import { clearAttack } from './combat';
import { onMonsterDamaged, onMonsterDeath } from './jungle';
import { onMinionDeath } from './minions';
import { grantGold, heroKillRewards } from './progression';
import { onStructureDestroyed } from './structures';
import { clearUnitEffects } from './status';
import { revealAttacker } from './vision';
import { zoneDeathTriggers } from './zones';

const MAX_ROUNDS = 8;

/** Fraction of missing HP a basic attack heals, per class trait (GAME_DESIGN §4). */
function basicAttackHealPct(heroClass: HeroClass): number {
  const trait = CLASS_TRAITS[heroClass] as { basicAttackHealMissingPct?: number };
  return trait.basicAttackHealMissingPct ?? 0;
}

export function damageSystem(world: World): void {
  for (let round = 0; round < MAX_ROUNDS && world.pendingDamage.length > 0; round++) applyRound(world);
  world.pendingDamage.length = 0;
}

function applyRound(world: World): void {
  const now = world.timeMs;
  const queue = world.pendingDamage.splice(0, world.pendingDamage.length);
  const killers = new Map<string, string>();
  const healers: SimHero[] = [];
  const drains: { hero: SimHero; amount: number }[] = [];
  const victims: SimUnit[] = [];

  for (const d of queue) {
    const target = world.getUnit(d.targetId);
    if (!target || target.dead || target.invulnerable || isUntargetable(target)) continue;
    const source = world.getUnit(d.sourceId);
    // vision: attacking from a bush reveals the attacker for a moment (dots do not)
    if (source && source.team !== target.team && d.kind !== 'dot') revealAttacker(source, now);
    const resist = d.damageType === 'physical' ? target.stats.armor : d.damageType === 'magic' ? target.stats.mr : 0;
    const amount = d.damageType === 'true' ? d.amount : mitigate(d.amount, resist);
    // shields: soonest-expiring first
    let rest = amount;
    let absorbed = 0;
    if (target.shields.length) {
      target.shields.sort((a, b) => a.endsAt - b.endsAt);
      for (const sh of target.shields) {
        if (rest <= 0) break;
        const take = Math.min(sh.amount, rest);
        sh.amount -= take;
        rest -= take;
        absorbed += take;
      }
      target.shields = target.shields.filter((s) => s.amount > 1e-9);
    }
    const wasAlive = target.hp > 0;
    target.hp -= rest;
    if (target.hp < 1 && hasStatus(target, 'undying')) target.hp = 1;
    target.lastDamagedAt = now;
    const credit = creditOf(world, source);
    if (credit && isHero(credit) && isHero(target) && credit.team !== target.team) {
      target.damagedBy.set(credit.id, now);
      if (amount > 0) world.heroHits.push({ attackerId: credit.id, victimId: target.id });
    }
    if ((target as SimNpc).monster && amount > 0) onMonsterDamaged(world, target as SimNpc, d.sourceId);
    for (const m of target.marks) if (m.trackDamage && m.sourceId === d.sourceId) m.tracked += amount;
    if (wasAlive && target.hp <= 0) {
      killers.set(target.id, d.sourceId);
      victims.push(target);
    }
    world.emit({
      type: 'damage',
      data: {
        sourceId: d.sourceId,
        targetId: target.id,
        amount,
        absorbed,
        damageType: d.damageType,
        source: d.kind ?? (d.isBasicAttack ? 'basic' : 'skill'),
        x: target.x,
        y: target.y,
      },
    });
    if (d.isBasicAttack && isHero(source) && basicAttackHealPct(source.heroClass) > 0) healers.push(source);
    // lifesteal (items): fraction of the post-mitigation basic-attack damage
    if (d.isBasicAttack && isHero(source) && source.stats.lifesteal > 0 && amount > 0) drains.push({ hero: source, amount: amount * source.stats.lifesteal });
    if (target.hooks.length && amount > 0 && target.hp > 0) fireHooks(world, target, 'onDamaged', source);
  }

  for (const h of healers) {
    if (h.dead || h.hp <= 0) continue;
    healUnit(world, h, (h.stats.maxHp - h.hp) * basicAttackHealPct(h.heroClass));
  }
  for (const d of drains) if (!d.hero.dead && d.hero.hp > 0) healUnit(world, d.hero, d.amount);

  for (const u of victims) {
    if (!u.dead && u.hp <= 0) killUnit(world, u, killers.get(u.id));
  }
}

/** Resolves a unit death: score, events, hooks (onKill, zone onUnitDeath, onUnitDeathNearby). */
export function killUnit(world: World, u: SimUnit, killerId: string | undefined): void {
  u.dead = true;
  u.hp = 0;
  cancelMotion(world, u);
  const killer = creditOf(world, killerId ? world.getUnit(killerId) : undefined);
  if (isHero(u)) killHero(world, u, killer?.id);
  else {
    world.emit({ type: 'death', data: { unitId: u.id, unitKind: u.kind, ...(killer ? { killerId: killer.id } : {}), assistIds: [] } });
    for (const h of world.heroes.values()) if (h.attackTargetId === u.id) clearAttack(h);
    if (u.kind === 'summon') world.summons.delete(u.id);
    const npc = u as SimNpc;
    if (npc.structure) onStructureDestroyed(world, npc, killer?.id);
    else if (npc.monster) onMonsterDeath(world, npc, killer?.id);
    else if (npc.minion) onMinionDeath(world, npc, killer?.id);
  }
  if (killer && !killer.dead && killer.team !== u.team && killer.hooks.length) fireHooks(world, killer, 'onKill', u);
  if (world.zones.size) zoneDeathTriggers(world, u);
  fireDeathNearby(world, u);
  clearUnitEffects(u);
}

function killHero(world: World, hero: SimHero, killerId: string | undefined): void {
  const now = world.timeMs;
  hero.deaths++;
  hero.respawnAt = now + respawnTimeMs(hero.level);
  clearAttack(hero);
  interruptHero(world, hero);
  hero.pendingMoves.length = 0;
  hero.castQueue.length = 0;

  const killer = killerId ? world.getUnit(killerId) : undefined;
  let multiKill = 0;
  let firstBlood = false;
  if (isHero(killer) && killer.team !== hero.team) {
    killer.kills++;
    killer.multiKills = now - killer.lastKillAt <= MULTI_KILL_WINDOW_MS ? killer.multiKills + 1 : 1;
    killer.lastKillAt = now;
    multiKill = killer.multiKills;
    let total = 0;
    for (const h of world.heroes.values()) total += h.kills;
    firstBlood = total === 1;
    heroKillRewards(world, killer, hero);
  }
  const assistIds: string[] = [];
  for (const [id, at] of hero.damagedBy) {
    if (id === killerId || now - at > ASSIST_WINDOW_MS) continue;
    const ally = world.heroes.get(id);
    if (!ally || ally.team === hero.team) continue;
    ally.assists++;
    assistIds.push(id);
  }
  // TBD (GD silent): assisting heroes share ASSIST_GOLD_SHARE × HERO_KILL_GOLD evenly; no assist XP.
  if (assistIds.length) {
    const each = (HERO_KILL_GOLD * ASSIST_GOLD_SHARE) / assistIds.length;
    for (const id of assistIds) grantGold(world, world.heroes.get(id)!, each, 'hero');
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
      ...(multiKill > 0 ? { multiKill } : {}),
      ...(firstBlood ? { firstBlood } : {}),
    },
  });
}

/** Summons credit their owner (kills, assists). */
function creditOf(world: World, u: SimUnit | undefined): SimUnit | undefined {
  if (u && u.kind === 'summon') return world.getUnit((u as SimSummon).ownerId) ?? u;
  return u;
}
