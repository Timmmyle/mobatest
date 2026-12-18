import type { BasicAttackDef } from './hero';
import type { PassiveDef } from './skills';
import type { Stats } from './stats';

/** One monster in a camp. XP/gold go to the killer (XP for boss: whole team, see constants). */
export interface MonsterDef {
  id: string;
  name: string;
  stats: Stats;
  collisionRadius: number;
  spriteSize: number;
  basicAttack: BasicAttackDef;
  xp: number;
  gold: number;
}

/** Reward granted when the camp's last monster dies. */
export type CampReward =
  /** Buff (passive) granted to the killer for `durationMs` (Red / Blue buff). */
  | { type: 'buff'; buffId: 'red' | 'blue'; durationMs: number; passive: PassiveDef }
  /** Boss: killer's team gets a Rift Herald that pushes for `durationMs`. */
  | { type: 'herald'; durationMs: number; heraldStats: Stats };

/** Camp template. Placement (position) lives in MapDef.camps. */
export interface JungleCampDef {
  id: string;
  kind: 'normal' | 'redBuff' | 'blueBuff' | 'boss';
  name: string;
  monsters: readonly MonsterDef[];
  /** Match time of first spawn, ms. */
  firstSpawnMs: number;
  /** Respawn delay after the camp is cleared, ms. */
  respawnMs: number;
  reward?: CampReward;
}
