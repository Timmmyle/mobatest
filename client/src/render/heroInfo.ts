import { CLASS_BASE_STATS, getHero, type HeroDef, type SkillDef, type SkillSlot, type WorldId } from '@rift/shared';
import { heroIdOf } from './frameState';
import { WORLD_COLOR, heroWorld } from './colors';

/** HeroDef for a hero view (heroId ?? defId); undefined for unknown ids. */
export function defOf(e: { defId: string }): HeroDef | undefined {
  try {
    return getHero(heroIdOf(e));
  } catch {
    return undefined;
  }
}

export function skillOf(def: HeroDef | undefined, slot: SkillSlot): SkillDef | undefined {
  return def?.skills[slot - 1];
}

export function worldOf(e: { defId: string }): WorldId | undefined {
  return defOf(e)?.world;
}

/** Per-hero placeholder color overrides (distinct silhouettes beyond the world color). */
const HERO_COLOR: Record<string, number> = {
  gorrum: 0x7c6f64, // stone grey-brown
  kage: 0x2e1f47, // near-black purple
  thietnguu: 0xd35400, // saffron monk robe (east)
  ragna: 0x3d9a55, // hunter green (wild)
  vesk: 0x5b2a86, // deep abyss violet
  nguyetco: 0xe8a9a0, // pale rose-ice (east)
  atlas7: 0x64748b, // steel grey-blue plating (machine)
  kharzul: 0x9f1239, // blood crimson (abyss)
  ion: 0x0d9488, // dark neon teal android (machine)
  morghul: 0x4d7c0f, // necrotic green (abyss)
  lumen: 0xfff1a8, // pale holy gold (light)
  // rex keeps the machine cyan
};

/** Placeholder body color of a hero: HeroDef.world, hash fallback when no def exists. */
export function heroColor(e: { defId: string }): number {
  const o = HERO_COLOR[heroIdOf(e)];
  if (o !== undefined) return o;
  return WORLD_COLOR[worldOf(e) ?? heroWorld(heroIdOf(e))];
}

/**
 * Display-only estimate of the local hero's basic attack damage (base AD + growth, no items/armor)
 * used for the last-hit hint. 0 when unknown. Not authoritative.
 */
export function lastHitDamage(local: { defId: string; level: number; dead: boolean } | null | undefined): number {
  if (!local || local.dead) return 0;
  const def = defOf(local);
  if (!def) return 0;
  const cs = CLASS_BASE_STATS[def.heroClass];
  return Math.round(cs.base.ad + (cs.growth.ad ?? 0) * Math.max(0, local.level - 1));
}
