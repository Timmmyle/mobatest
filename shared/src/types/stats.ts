/**
 * Combat stats of a unit. All in world units:
 * - attackSpeed: attacks per second
 * - attackRange / moveSpeed: px and px/s
 * - cdr, lifesteal: fraction 0..1
 */
export interface Stats {
  maxHp: number;
  /** Attack damage (physical). */
  ad: number;
  /** Ability power. Heroes start at 0; items add it. */
  ap: number;
  armor: number;
  /** Magic resist. */
  mr: number;
  attackSpeed: number;
  attackRange: number;
  moveSpeed: number;
  /** Cooldown reduction fraction (0.2 = −20% cooldown). */
  cdr: number;
  /** Fraction of basic-attack damage healed. */
  lifesteal: number;
  /**
   * HP regenerated per second while alive (never above maxHp). Optional: units without it
   * (minions, monsters, structures) do not regenerate. Heroes get a class base + growth
   * (CLASS_BASE_STATS); items / buffs / statMods add flat or pct like any other stat.
   */
  hpRegen?: number;
}

/** Name of one stat. */
export type StatKey = keyof Stats;

/** Flat amount added per level after level 1 (`stat = base + growth × (level − 1)`). */
export type StatGrowth = Partial<Stats>;

/** Base stats at level 1 plus per-level growth. */
export interface StatBlock {
  base: Stats;
  growth: StatGrowth;
}

/**
 * Stat modifier: `flat` adds, `pct` multiplies the post-flat value by (1 + value).
 * Example: `{ stat: 'moveSpeed', mode: 'pct', value: 0.3 }` = +30% move speed.
 */
export interface StatMod {
  stat: StatKey;
  mode: 'flat' | 'pct';
  value: number;
}
