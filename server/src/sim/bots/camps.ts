/*
 * Jungle helpers for bots: which side a camp belongs to, its living monsters, whether it is resetting
 * (leash), and a rough estimate of the damage a hero takes clearing it alone. Read from the camp /
 * monster data only (never from camp ids).
 */
import type { Team } from '@rift/shared';
import type { SimCamp, SimHero, SimNpc } from '../types';
import type { World } from '../World';

/** 'neutral' for the boss camp; otherwise the team whose fountain is closer. */
export function campSide(world: World, camp: SimCamp): Team | 'neutral' {
  if (camp.def.kind === 'boss') return 'neutral';
  const b = world.map.bases.blue.fountain;
  const r = world.map.bases.red.fountain;
  const db = Math.hypot(camp.x - b.x, camp.y - b.y);
  const dr = Math.hypot(camp.x - r.x, camp.y - r.y);
  if (Math.abs(db - dr) < 1) return 'neutral';
  return db < dr ? 'blue' : 'red';
}

export function campMonsters(world: World, camp: SimCamp): SimNpc[] {
  const out: SimNpc[] = [];
  for (const id of camp.alive) {
    const m = world.npcs.get(id);
    if (m && !m.dead) out.push(m);
  }
  return out;
}

/** A monster of the camp walks home after a leash reset (invulnerable until it arrives). */
export function campResetting(world: World, camp: SimCamp): boolean {
  for (const id of camp.alive) if (world.npcs.get(id)?.monster?.returning) return true;
  return false;
}

/** What the estimate needs from a monster (a living SimNpc or a fresh MonsterDef). */
export interface MonsterLike {
  hp: number;
  stats: { ad: number; attackSpeed: number; armor: number };
}

/** Monsters of a camp as they spawn (full HP). */
export function freshMonsters(camp: SimCamp): MonsterLike[] {
  return camp.def.monsters.map((m) => ({ hp: m.stats.maxHp, stats: m.stats }));
}

/** Physical damage multiplier for `armor` (same shape as the damage formula: 100 / (100 + armor)). */
function mitigation(armor: number): number {
  return armor >= 0 ? 100 / (100 + armor) : 2 - 100 / (100 - armor);
}

/** Skills add roughly this much to a hero's basic-attack dps while clearing. */
const SKILL_DPS_BONUS = 1.3;

/**
 * Damage `hero` takes clearing `monsters` alone: weakest first, every living monster keeps hitting
 * until it dies. Lifesteal / regen ignored (pessimistic).
 */
export function campDamageEstimate(hero: SimHero, monsters: readonly MonsterLike[]): number {
  return partyDamageEstimate([hero], monsters);
}

/** Same for a group hitting together (average armor of the group: anyone may be the target). */
export function partyDamageEstimate(party: readonly SimHero[], monsters: readonly MonsterLike[]): number {
  if (party.length === 0) return Infinity;
  let dps = 0;
  let armor = 0;
  for (const h of party) {
    dps += Math.max(1, h.stats.ad * h.stats.attackSpeed * SKILL_DPS_BONUS);
    armor += h.stats.armor / party.length;
  }
  const list = [...monsters].sort((a, b) => a.hp - b.hp);
  let t = 0;
  let taken = 0;
  for (const m of list) {
    t += m.hp / (dps * mitigation(m.stats.armor));
    taken += m.stats.ad * m.stats.attackSpeed * mitigation(armor) * t;
  }
  return taken;
}
