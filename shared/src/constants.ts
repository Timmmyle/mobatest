/*
 * Game constants. Source of truth: docs/GAME_DESIGN.md (section noted per block).
 * Values marked "TBD" are NOT in GAME_DESIGN yet: placeholders chosen by the architect,
 * tune them and update GAME_DESIGN when decided.
 */
import type { HeroClass, SkillSlot } from './types/common';
import type { StatBlock, Stats } from './types/stats';

// ── Time & space ──────────────────────────────────────────────────────────────
/** Server tick length (GAME_DESIGN §7: 20 Hz). */
export const TICK_MS = 50;
export const TICK_RATE = 1000 / TICK_MS;
/** Art tile size in art px (GAME_DESIGN §2). */
export const ART_TILE = 16;
/** Art px → world px scale. */
export const ART_SCALE = 3;
/** 1 tile in world px. */
export const TILE = ART_TILE * ART_SCALE; // 48
/** Map size in tiles (GAME_DESIGN §5): square 80x80. */
export const MAP_COLS = 80;
export const MAP_ROWS = 80;

// ── Network / rooms ──────────────────────────────────────────────────────────
export const DEFAULT_SERVER_PORT = 2567;
export const CLIENT_DEV_PORT = 5173;
/** Colyseus room name of a match. */
export const ROOM_MATCH = 'match';
/** 5v5 (GAME_DESIGN §7): more heroes per lane = more fights, faster matches. */
export const TEAM_SIZE = 5;
export const MAX_PLAYERS = TEAM_SIZE * 2;
/** Client renders other entities this far in the past (GAME_DESIGN §7). */
export const INTERPOLATION_DELAY_MS = 100;
/** Seat kept for a disconnected player (GAME_DESIGN §7). */
export const RECONNECT_HOLD_MS = 60_000;
/** Hero select phase (GAME_DESIGN §7). */
export const HERO_SELECT_MS = 30_000;

// ── Controls (GAME_DESIGN §3) ────────────────────────────────────────────────
/** Click on empty ground → attack the enemy nearest to the cursor within this radius. */
export const BASIC_ATTACK_PICK_RADIUS = 120;
/** Unit-targeted skill without targetId → nearest valid unit to the cursor within this radius. */
export const UNIT_TARGET_PICK_RADIUS = 120;
/** Straight skillshots fly at least this fast (px/s). */
export const PROJECTILE_MIN_SPEED = 900;
/** Recall channel (B). Moving or taking damage cancels. */
export const RECALL_MS = 5_000;

// ── Levels & XP (GAME_DESIGN §4) ─────────────────────────────────────────────
export const MAX_LEVEL = 10;
/** Total XP needed to BE at level i+1 (index 0 = level 1). */
export const XP_TABLE: readonly number[] = [0, 280, 660, 1140, 1720, 2400, 3180, 4060, 5040, 6120];
/** Max rank per skill slot. */
export const SKILL_MAX_RANK: Readonly<Record<SkillSlot, number>> = { 1: 4, 2: 4, 3: 2 };
/** Hero level required for ult rank 1 and 2. */
export const ULT_UNLOCK_LEVELS: readonly number[] = [4, 8];
/** Skill points: 1 at level 1, +1 per level. */
export const SKILL_POINTS_PER_LEVEL = 1;

export const MINION_XP = { melee: 60, ranged: 30 } as const;
/** Minion XP is split among allied heroes within this radius of the dying minion. */
export const XP_SHARE_RADIUS = 1400;
/**
 * Shared lane XP bonus (5v5 pace): split between n heroes, the pool grows by this per extra hero
 * (2 heroes get 62.5% each instead of 50%), so sharing a lane does not slow levels down much.
 */
export const XP_SHARE_BONUS_PER_HERO = 0.25;
/** Jungle monster XP range per camp (content picks inside it). */
export const JUNGLE_XP_RANGE = { min: 80, max: 150 } as const;
/** Boss XP, given to every hero of the killing team. */
export const BOSS_XP_TEAM = 400;
/** Hero kill XP = BASE + PER_LEVEL × max(0, victimLevel − killerLevel). */
export const HERO_KILL_XP_BASE = 150;
export const HERO_KILL_XP_PER_LEVEL = 40;

// ── Gold (GAME_DESIGN §4) ────────────────────────────────────────────────────
export const START_GOLD = 500;
export const PASSIVE_GOLD_PER_SEC = 2;
/** Minion gold, last hit only. */
export const MINION_GOLD = { melee: 20, ranged: 15 } as const;
export const HERO_KILL_GOLD = 300;
/** Tower gold, to every hero of the destroying team. */
export const TOWER_GOLD_TEAM = 150;
export const ITEM_SLOTS = 5;
/** Shop usable within this radius of own nexus. */
export const SHOP_RADIUS = 600;
/** TBD: fraction of cost refunded on sell (not in GAME_DESIGN). */
export const SELL_REFUND_RATIO = 0.5;
/** TBD: cooldown reduction cap (not in GAME_DESIGN). */
export const MAX_CDR = 0.4;

// ── Death ────────────────────────────────────────────────────────────────────
/** Respawn = BASE + PER_LEVEL × level (ms). */
export const RESPAWN_BASE_MS = 6_000;
export const RESPAWN_PER_LEVEL_MS = 1_500;
/** TBD: fountain heal, fraction of max HP per second (not in GAME_DESIGN). */
export const FOUNTAIN_HEAL_PCT_PER_SEC = 0.1;
/** TBD (GD silent): fountain heal / shop zone radius around BaseDef.fountain (px). */
export const FOUNTAIN_RADIUS = 350;

// ── Vision (GAME_DESIGN §5) ──────────────────────────────────────────────────
export const VISION_RADIUS = { hero: 1200, minion: 800, tower: 1000 } as const;

// ── Hero class base stats (GAME_DESIGN §4) ───────────────────────────────────
// Growth = flat per level after 1. attackSpeed has no flat growth; marksman trait handles it.
// hpRegen = HP per second while alive (GAME_DESIGN §4 table).
const stats = (s: Omit<Stats, 'ap' | 'cdr' | 'lifesteal'>): Stats => ({ ...s, ap: 0, cdr: 0, lifesteal: 0 });

export const CLASS_BASE_STATS: Readonly<Record<HeroClass, StatBlock>> = {
  tank: {
    base: stats({ maxHp: 650, ad: 55, armor: 35, mr: 32, attackSpeed: 0.65, attackRange: 125, moveSpeed: 330, hpRegen: 2.0 }),
    growth: { maxHp: 95, ad: 3, armor: 4, mr: 2, hpRegen: 0.25 },
  },
  fighter: {
    base: stats({ maxHp: 580, ad: 62, armor: 30, mr: 30, attackSpeed: 0.7, attackRange: 135, moveSpeed: 340, hpRegen: 1.6 }),
    growth: { maxHp: 85, ad: 4, armor: 3.5, mr: 1.5, hpRegen: 0.2 },
  },
  assassin: {
    base: stats({ maxHp: 520, ad: 66, armor: 25, mr: 30, attackSpeed: 0.72, attackRange: 125, moveSpeed: 350, hpRegen: 1.2 }),
    growth: { maxHp: 75, ad: 4, armor: 3, mr: 1.5, hpRegen: 0.15 },
  },
  mage: {
    base: stats({ maxHp: 500, ad: 50, armor: 20, mr: 30, attackSpeed: 0.65, attackRange: 500, moveSpeed: 330, hpRegen: 1.0 }),
    growth: { maxHp: 70, ad: 3, armor: 3, mr: 1, hpRegen: 0.12 },
  },
  marksman: {
    base: stats({ maxHp: 500, ad: 60, armor: 22, mr: 30, attackSpeed: 0.68, attackRange: 550, moveSpeed: 335, hpRegen: 1.0 }),
    growth: { maxHp: 75, ad: 3, armor: 3, mr: 1, hpRegen: 0.12 },
  },
};

/** Class traits (GAME_DESIGN §4 "Đặc tính hệ"). Engine implements each by hand. */
export const CLASS_TRAITS = {
  /** −15% CC duration. */
  tank: { ccReduction: 0.15 },
  /** Basic attack heals 3% of missing HP. */
  fighter: { basicAttackHealMissingPct: 0.03 },
  /** Out of combat 3s → +20% move speed. */
  assassin: { outOfCombatMs: 3_000, moveSpeedPct: 0.2 },
  /** Skill hit on a hero → −0.5s cooldown on the other skills (once per cast). */
  mage: { skillHitCdReduceMs: 500 },
  /** +4% attack speed per level (multiplies base attack speed). */
  marksman: { attackSpeedPctPerLevel: 0.04 },
} as const;

// ── Structures & minions (GAME_DESIGN §5, "gợi ý, tinh chỉnh sau") ─────────────
export interface TowerStats {
  maxHp: number;
  damage: number;
  range: number;
  /** TBD: shots per second (not in GAME_DESIGN). */
  attackSpeed: number;
}

export const TOWER_STATS: Readonly<Record<'outer' | 'inner' | 'nexus', TowerStats>> = {
  outer: { maxHp: 2200, damage: 150, range: 550, attackSpeed: 1 },
  inner: { maxHp: 2700, damage: 170, range: 550, attackSpeed: 1 },
  /** TBD: nexus guard tower has no numbers in GAME_DESIGN; uses inner tower values. */
  nexus: { maxHp: 2700, damage: 170, range: 550, attackSpeed: 1 },
};
/** Each consecutive tower shot on the same hero: +25% damage. */
export const TOWER_RAMP_PER_HIT = 0.25;
export const NEXUS_HP = 4_000;
/** The nexus shoots like a tower (same target rules), a bit harder than the towers in front of it. */
export const NEXUS_STATS: TowerStats = { maxHp: NEXUS_HP, damage: 190, range: 550, attackSpeed: 1 };

/** Basic attacks of heroes slow enemy heroes: fraction of move speed removed, and for how long. */
export const BASIC_HIT_SLOW = 0.45;
export const BASIC_HIT_SLOW_MS = 500;
/** Hero kills at most this far apart count as one multi kill (double, triple...). */
export const MULTI_KILL_WINDOW_MS = 10_000;

const minion = (maxHp: number, ad: number, attackRange: number): Stats => ({
  maxHp,
  ad,
  ap: 0,
  armor: 0,
  mr: 0,
  attackSpeed: 1, // TBD: not in GAME_DESIGN
  attackRange,
  moveSpeed: 300,
  cdr: 0,
  lifesteal: 0,
});

export const MINION_STATS: Readonly<Record<'melee' | 'ranged', Stats>> = {
  melee: minion(450, 12, 110),
  ranged: minion(300, 22, 500),
};
export const MINION_WAVE_INTERVAL_MS = 30_000;
/** TBD: first wave time (not in GAME_DESIGN). */
export const MINION_FIRST_WAVE_MS = 15_000;
/** Per lane per wave. */
export const MINION_WAVE = { melee: 3, ranged: 1 } as const;

// ── Jungle (GAME_DESIGN §5) ──────────────────────────────────────────────────
export const CAMP_RESPAWN_MS = 60_000;
export const BUFF_CAMP_RESPAWN_MS = 120_000;
export const BUFF_DURATION_MS = 90_000;
export const BOSS_FIRST_SPAWN_MS = 8 * 60_000;
export const BOSS_RESPAWN_MS = 240_000;
export const HERALD_DURATION_MS = 60_000;
/** Monsters chase at most this far from their camp, then reset. */
export const JUNGLE_LEASH_RANGE = 700;
export const RED_BUFF_SLOW = 0.15;
export const BLUE_BUFF_CDR = 0.2;
