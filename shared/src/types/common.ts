/** Team side. Blue starts bottom-left, red top-right (map agent decides exact spots). */
export type Team = 'blue' | 'red';

/** The 5 worlds of GAME_DESIGN §1. Drives placeholder color and art style. */
export type WorldId = 'light' | 'east' | 'machine' | 'wild' | 'abyss';

/** The 5 hero classes of GAME_DESIGN §4. */
export type HeroClass = 'tank' | 'fighter' | 'assassin' | 'mage' | 'marksman';

/** Skill slot pressed with key 1/2/3. 3 is the ultimate. */
export type SkillSlot = 1 | 2 | 3;

/** 2D vector in world px. */
export interface Vec2 {
  x: number;
  y: number;
}

/** Damage type. physical → armor, magic → magic resist, true → unmitigated. */
export type DamageType = 'physical' | 'magic' | 'true';

/** Every simulated thing that can be targeted / damaged. */
export type UnitKind = 'hero' | 'minion' | 'monster' | 'boss' | 'tower' | 'nexus' | 'summon' | 'herald';

/** Hero difficulty tier (GAME_DESIGN §6: easy / specialist / hard per class). */
export type Difficulty = 'easy' | 'specialist' | 'hard';

/**
 * A number that may vary with skill rank.
 * - `number`: same value at every rank.
 * - `number[]`: value per rank, index 0 = rank 1. Length must equal the skill's maxRank.
 */
export type Scalar = number | readonly number[];
