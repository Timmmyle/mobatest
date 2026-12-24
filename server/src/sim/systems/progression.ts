/*
 * XP, levels and gold (GAME_DESIGN §4, T4.1).
 *  - XP is cumulative; level = levelFromXp(xp) (XP_TABLE). Each level gained: +1 skill point,
 *    base stats of the new level (missing HP kept), `levelUp` event.
 *  - Gold is an integer. Passive gold: PASSIVE_GOLD_PER_SEC credited once per second of match time
 *    (no event: it would spam). Other gold sends a `gold` event to the owner only.
 *  - Hero kill: killer gets heroKillXp(victim, killer) and HERO_KILL_GOLD (assists get nothing: not in GD).
 *  - Minion XP (shareXpNear) is split among allied heroes within XP_SHARE_RADIUS – ready for M5 minions.
 */
import {
  HERO_KILL_GOLD,
  PASSIVE_GOLD_PER_SEC,
  TICK_MS,
  XP_SHARE_BONUS_PER_HERO,
  XP_SHARE_RADIUS,
  heroKillXp,
  levelFromXp,
  type GoldEvent,
  type Team,
} from '@rift/shared';
import type { SimHero, SimUnit } from '../types';
import type { World } from '../World';

/** Adds XP (dead heroes too) and applies every level gained. */
export function grantXp(world: World, hero: SimHero, amount: number): void {
  if (amount <= 0 || world.practice) return; // practice: levels are chosen
  hero.xp += amount;
  const target = levelFromXp(hero.xp);
  while (hero.level < target) world.setLevel(hero, hero.level + 1, { keepXp: true });
}

export function grantGold(world: World, hero: SimHero, amount: number, reason: GoldEvent['reason']): void {
  const n = Math.round(amount);
  if (n <= 0) return;
  hero.gold += n;
  world.emit({ type: 'gold', data: { heroId: hero.id, amount: n, reason }, onlyTo: hero.id });
}

/** Hero killed `victim` (enemy hero). */
export function heroKillRewards(world: World, killer: SimHero, victim: SimHero): void {
  grantXp(world, killer, heroKillXp(victim.level, killer.level));
  grantGold(world, killer, HERO_KILL_GOLD, 'hero');
}

/** Every hero of `team` gets `xp` (boss). */
export function grantTeamXp(world: World, team: Team, xp: number): void {
  for (const h of world.heroes.values()) if (h.team === team) grantXp(world, h, xp);
}

export function grantTeamGold(world: World, team: Team, gold: number, reason: GoldEvent['reason']): void {
  for (const h of world.heroes.values()) if (h.team === team) grantGold(world, h, gold, reason);
}

/** Splits `xp` (plus XP_SHARE_BONUS_PER_HERO per extra hero) among living heroes of `team` within XP_SHARE_RADIUS of `at`. */
export function shareXpNear(world: World, team: Team, at: SimUnit, xp: number): void {
  const near: SimHero[] = [];
  for (const h of world.heroes.values()) {
    if (h.team !== team || h.dead) continue;
    if (Math.hypot(h.x - at.x, h.y - at.y) <= XP_SHARE_RADIUS) near.push(h);
  }
  if (near.length === 0) return;
  const each = (xp * (1 + XP_SHARE_BONUS_PER_HERO * (near.length - 1))) / near.length;
  for (const h of near) grantXp(world, h, each);
}

/** Passive gold, part of the economy step. Credited on each full second of match time. */
export function passiveGold(world: World): void {
  const next = world.timeMs + TICK_MS;
  if (Math.floor(next / 1000) === Math.floor(world.timeMs / 1000)) return;
  for (const h of world.heroes.values()) h.gold += PASSIVE_GOLD_PER_SEC;
}
