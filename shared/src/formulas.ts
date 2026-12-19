/*
 * Pure game formulas (GAME_DESIGN §4). No state, no randomness: safe on server and client.
 */
import {
  CLASS_BASE_STATS,
  CLASS_TRAITS,
  HERO_KILL_XP_BASE,
  HERO_KILL_XP_PER_LEVEL,
  MAX_CDR,
  MAX_LEVEL,
  RESPAWN_BASE_MS,
  RESPAWN_PER_LEVEL_MS,
  SKILL_MAX_RANK,
  TOWER_RAMP_PER_HIT,
  ULT_UNLOCK_LEVELS,
  XP_TABLE,
} from './constants';
import type { HeroClass, Scalar, SkillSlot } from './types/common';
import type { StatGrowth, Stats } from './types/stats';

/**
 * Damage after armor / magic resist: `dmg × 100 / (100 + resist)`.
 * Negative resist is treated as 0 (no amplification) until GAME_DESIGN says otherwise.
 */
export function mitigate(damage: number, resist: number): number {
  return (damage * 100) / (100 + Math.max(0, resist));
}

/** Stats at `level` (1-based): base + growth × (level − 1). Level is clamped to 1..MAX_LEVEL. */
export function statsAtLevel(base: Stats, growth: StatGrowth, level: number): Stats {
  const n = clampLevel(level) - 1;
  const out = { ...base };
  for (const key of Object.keys(growth) as (keyof Stats)[]) {
    out[key] = (base[key] ?? 0) + (growth[key] ?? 0) * n;
  }
  return out;
}

/**
 * Hero stats at level from its class base stats, optional per-hero flat overrides,
 * and the marksman trait (+4% base attack speed per level).
 */
export function heroStatsAtLevel(
  heroClass: HeroClass,
  level: number,
  overrides?: Partial<Stats>,
  growthOverrides?: StatGrowth,
): Stats {
  const block = CLASS_BASE_STATS[heroClass];
  const base = addStats(block.base, overrides);
  const growth: StatGrowth = { ...block.growth };
  if (growthOverrides) {
    for (const key of Object.keys(growthOverrides) as (keyof Stats)[]) {
      growth[key] = (growth[key] ?? 0) + (growthOverrides[key] ?? 0);
    }
  }
  const s = statsAtLevel(base, growth, level);
  if (heroClass === 'marksman') {
    s.attackSpeed = base.attackSpeed * (1 + CLASS_TRAITS.marksman.attackSpeedPctPerLevel * (clampLevel(level) - 1));
  }
  return s;
}

/** Level (1..MAX_LEVEL) for a total XP amount. */
export function levelFromXp(xp: number): number {
  let level = 1;
  for (let i = 1; i < XP_TABLE.length; i++) {
    if (xp >= XP_TABLE[i]!) level = i + 1;
    else break;
  }
  return Math.min(level, MAX_LEVEL);
}

/** XP still needed for the next level, or 0 at max level. */
export function xpToNextLevel(xp: number): number {
  const level = levelFromXp(xp);
  if (level >= MAX_LEVEL) return 0;
  return XP_TABLE[level]! - xp;
}

/** Respawn time in ms: 6s + 2s × level. */
export function respawnTimeMs(level: number): number {
  return RESPAWN_BASE_MS + RESPAWN_PER_LEVEL_MS * clampLevel(level);
}

/** XP for killing a hero: 150 + 40 × max(0, victimLevel − killerLevel). */
export function heroKillXp(victimLevel: number, killerLevel: number): number {
  return HERO_KILL_XP_BASE + HERO_KILL_XP_PER_LEVEL * Math.max(0, victimLevel - killerLevel);
}

/** CC duration after reduction (tank trait 0.15). */
export function ccDuration(durationMs: number, reduction: number): number {
  return durationMs * (1 - reduction);
}

/** Tower damage on a hero after `consecutiveHits` previous hits in a row: base × (1 + 0.25 × n). */
export function towerDamage(base: number, consecutiveHits: number): number {
  return base * (1 + TOWER_RAMP_PER_HIT * Math.max(0, consecutiveHits));
}

/** Resolve a rank-dependent value. rank is 1-based; out-of-range ranks clamp to the array ends. */
export function scalarAt(value: Scalar, rank: number): number {
  if (typeof value === 'number') return value;
  if (value.length === 0) return 0;
  const i = Math.min(Math.max(rank, 1), value.length) - 1;
  return value[i]!;
}

/** Skill points the hero should have earned at `level` (1 per level). */
export function skillPointsAtLevel(level: number): number {
  return clampLevel(level);
}

/**
 * Can the hero put a point into `slot`? Rules from GAME_DESIGN §4:
 * needs an unspent point, rank below the slot max, ult rank r needs level ≥ ULT_UNLOCK_LEVELS[r−1].
 */
export function canLevelSkill(slot: SkillSlot, currentRank: number, level: number, unspentPoints: number): boolean {
  if (unspentPoints <= 0) return false;
  if (currentRank >= SKILL_MAX_RANK[slot]) return false;
  if (slot === 3) {
    const required = ULT_UNLOCK_LEVELS[currentRank];
    if (required === undefined || level < required) return false;
  }
  return true;
}

/** Cooldown after cdr (fraction, capped at MAX_CDR). */
export function cooldownAfterCdr(cooldownMs: number, cdr: number): number {
  return cooldownMs * (1 - Math.min(Math.max(cdr, 0), MAX_CDR));
}

function clampLevel(level: number): number {
  return Math.min(Math.max(Math.floor(level), 1), MAX_LEVEL);
}

function addStats(base: Stats, add?: Partial<Stats>): Stats {
  const out = { ...base };
  if (!add) return out;
  for (const key of Object.keys(add) as (keyof Stats)[]) {
    out[key] = (base[key] ?? 0) + (add[key] ?? 0);
  }
  return out;
}
