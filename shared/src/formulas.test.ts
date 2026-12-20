import { describe, expect, it } from 'vitest';
import { CLASS_BASE_STATS, MAX_LEVEL, XP_TABLE } from './constants';
import {
  canLevelSkill,
  ccDuration,
  cooldownAfterCdr,
  heroKillXp,
  heroStatsAtLevel,
  levelFromXp,
  mitigate,
  respawnTimeMs,
  scalarAt,
  statsAtLevel,
  towerDamage,
  xpToNextLevel,
} from './formulas';

describe('mitigate', () => {
  it('applies dmg × 100 / (100 + resist)', () => {
    expect(mitigate(100, 0)).toBe(100);
    expect(mitigate(100, 100)).toBe(50);
    expect(mitigate(200, 35)).toBeCloseTo(148.148, 2);
  });
  it('treats negative resist as 0', () => {
    expect(mitigate(100, -20)).toBe(100);
  });
});

describe('statsAtLevel', () => {
  const { base, growth } = CLASS_BASE_STATS.tank;
  it('returns base stats at level 1', () => {
    expect(statsAtLevel(base, growth, 1)).toEqual(base);
  });
  it('adds growth × (level − 1)', () => {
    const s = statsAtLevel(base, growth, 5);
    expect(s.maxHp).toBe(650 + 95 * 4);
    expect(s.ad).toBe(55 + 3 * 4);
    expect(s.armor).toBe(35 + 4 * 4);
    expect(s.mr).toBe(32 + 2 * 4);
    expect(s.attackSpeed).toBe(0.65);
    expect(s.moveSpeed).toBe(330);
  });
  it('clamps level to 1..MAX_LEVEL', () => {
    expect(statsAtLevel(base, growth, 0)).toEqual(base);
    expect(statsAtLevel(base, growth, 99).maxHp).toBe(650 + 95 * (MAX_LEVEL - 1));
  });
  it('does not mutate the input', () => {
    statsAtLevel(base, growth, 10);
    expect(base.maxHp).toBe(650);
  });
});

describe('heroStatsAtLevel', () => {
  it('uses class base stats from GAME_DESIGN', () => {
    expect(heroStatsAtLevel('fighter', 1).maxHp).toBe(580);
    expect(heroStatsAtLevel('assassin', 1).moveSpeed).toBe(350);
    expect(heroStatsAtLevel('mage', 1).attackRange).toBe(500);
  });
  it('marksman gains +4% base attack speed per level', () => {
    expect(heroStatsAtLevel('marksman', 1).attackSpeed).toBeCloseTo(0.68);
    expect(heroStatsAtLevel('marksman', 6).attackSpeed).toBeCloseTo(0.68 * 1.2);
    expect(heroStatsAtLevel('mage', 6).attackSpeed).toBeCloseTo(0.65);
  });
  it('applies flat overrides', () => {
    expect(heroStatsAtLevel('tank', 2, { maxHp: 50 }, { maxHp: 5 }).maxHp).toBe(700 + 100);
  });
});

describe('levelFromXp / xpToNextLevel', () => {
  it('matches the XP table boundaries', () => {
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(279)).toBe(1);
    expect(levelFromXp(280)).toBe(2);
    expect(levelFromXp(1139)).toBe(3);
    expect(levelFromXp(1140)).toBe(4);
    expect(levelFromXp(6120)).toBe(10);
    expect(levelFromXp(999_999)).toBe(10);
  });
  it('every table entry maps to its level', () => {
    XP_TABLE.forEach((xp, i) => expect(levelFromXp(xp)).toBe(i + 1));
  });
  it('xpToNextLevel', () => {
    expect(xpToNextLevel(0)).toBe(280);
    expect(xpToNextLevel(300)).toBe(360);
    expect(xpToNextLevel(7000)).toBe(0);
  });
});

describe('respawnTimeMs', () => {
  it('is 6s + 1.5s × level', () => {
    expect(respawnTimeMs(1)).toBe(7500);
    expect(respawnTimeMs(10)).toBe(21000);
  });
});

describe('heroKillXp', () => {
  it('is 150 + 40 × max(0, victim − killer)', () => {
    expect(heroKillXp(5, 5)).toBe(150);
    expect(heroKillXp(7, 4)).toBe(270);
    expect(heroKillXp(2, 6)).toBe(150);
  });
});

describe('misc', () => {
  it('ccDuration applies reduction', () => {
    expect(ccDuration(1000, 0.15)).toBe(850);
  });
  it('towerDamage ramps 25% per consecutive hit', () => {
    expect(towerDamage(150, 0)).toBe(150);
    expect(towerDamage(150, 2)).toBe(225);
  });
  it('scalarAt reads per-rank arrays', () => {
    expect(scalarAt(5, 3)).toBe(5);
    expect(scalarAt([10, 20, 30, 40], 1)).toBe(10);
    expect(scalarAt([10, 20, 30, 40], 4)).toBe(40);
    expect(scalarAt([10, 20], 5)).toBe(20);
    expect(scalarAt([10, 20], 0)).toBe(10);
  });
  it('cooldownAfterCdr caps at MAX_CDR', () => {
    expect(cooldownAfterCdr(10_000, 0.2)).toBe(8000);
    expect(cooldownAfterCdr(10_000, 0.9)).toBe(6000);
  });
});

describe('canLevelSkill', () => {
  it('needs an unspent point', () => {
    expect(canLevelSkill(1, 0, 1, 0)).toBe(false);
    expect(canLevelSkill(1, 0, 1, 1)).toBe(true);
  });
  it('caps basic skills at rank 4', () => {
    expect(canLevelSkill(2, 3, 7, 1)).toBe(true);
    expect(canLevelSkill(2, 4, 9, 1)).toBe(false);
  });
  it('ult unlocks at level 4 and 8, max rank 2', () => {
    expect(canLevelSkill(3, 0, 3, 1)).toBe(false);
    expect(canLevelSkill(3, 0, 4, 1)).toBe(true);
    expect(canLevelSkill(3, 1, 7, 1)).toBe(false);
    expect(canLevelSkill(3, 1, 8, 1)).toBe(true);
    expect(canLevelSkill(3, 2, 10, 1)).toBe(false);
  });
});
