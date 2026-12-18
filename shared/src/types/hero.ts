import type { Difficulty, HeroClass, WorldId } from './common';
import type { PassiveDef, SkillDef } from './skills';
import type { StatGrowth, Stats } from './stats';

/** How a unit's basic attack is delivered. */
export interface BasicAttackDef {
  type: 'melee' | 'ranged';
  /** Ranged only: projectile speed px/s (basic attacks are homing). */
  projectileSpeed?: number;
  /** Time from attack start to damage, ms. */
  windupMs: number;
}

/** Allied unit created by a SummonEffect (Mor'Ghul skeletons). */
export interface SummonDef {
  id: string;
  name: string;
  stats: Stats;
  collisionRadius: number;
  basicAttack: BasicAttackDef;
  /** 'attackNearest': walk to and attack the nearest enemy within 600px of the owner, else follow owner. */
  ai: 'attackNearest' | 'none';
}

/**
 * Full hero definition. One file per hero in `shared/src/heroes/<id>.ts`.
 * Stats = CLASS_BASE_STATS[heroClass] + statOverrides (flat), growth likewise.
 */
export interface HeroDef {
  id: string;
  name: string;
  /** Short epithet, e.g. "Golem đá". */
  title: string;
  world: WorldId;
  heroClass: HeroClass;
  difficulty: Difficulty;
  /** Art size in art px (32, tanks 40). Render ×3. */
  spriteSize: number;
  /** Collision circle radius in world px. */
  collisionRadius: number;
  /** Flat adjustments on top of the class base stats (usually empty). */
  statOverrides?: Partial<Stats>;
  growthOverrides?: StatGrowth;
  basicAttack: BasicAttackDef;
  passive: PassiveDef;
  /** Slots 1, 2, 3 in order. */
  skills: readonly [SkillDef, SkillDef, SkillDef];
  summons?: readonly SummonDef[];
}
