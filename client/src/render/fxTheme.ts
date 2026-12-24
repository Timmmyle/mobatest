import { shade } from './colors';
import { skillRefById, walkTree } from './skillLogic';

/** Palette of one skill look: main body color, bright accent/core, dark outline. */
export interface FxTheme {
  main: number;
  accent: number;
  dark: number;
}

const mk = (main: number, accent: number): FxTheme => ({ main, accent, dark: shade(main, 0.4) });

/** Per fx-name palettes (the fx ids declared in shared hero data). Unknown fx fall back to the hero color. */
export const FX_THEME: Readonly<Record<string, FxTheme>> = {
  // existing heroes
  slash: mk(0xfacc15, 0xffffff),
  arrowRain: mk(0x4ade80, 0xdcfce7),
  sacredArrow: mk(0x86efac, 0xfef9c3),
  fireball: mk(0xf97316, 0xfde047),
  firewall: mk(0xea580c, 0xfde047),
  meteor: mk(0xdc2626, 0xfb923c),
  rockThrow: mk(0x78716c, 0xd6d3d1),
  stoneSkin: mk(0x78716c, 0xd6d3d1),
  earthquake: mk(0x78716c, 0xd6d3d1),
  dart: mk(0x7c3aed, 0xe5e7eb),
  smoke: mk(0x6b5b8c, 0xc4b5fd),
  assassinate: mk(0x7c3aed, 0xef4444),
  goldenBell: mk(0xfbbf24, 0xfff7d6),
  lionRoar: mk(0xf97316, 0xfff7d6),
  spearThrust: mk(0x4ade80, 0xe5e7eb),
  spearSpin: mk(0x4ade80, 0xe5e7eb),
  javelin: mk(0x4ade80, 0xe5e7eb),
  shadowClaw: mk(0x7c3aed, 0xf5f3ff),
  nightfall: mk(0x4c1d95, 0xddd6fe),
  iceArrow: mk(0x38bdf8, 0xe0f2fe),
  iceRing: mk(0x38bdf8, 0xe0f2fe),
  blizzard: mk(0x7dd3fc, 0xffffff),
  scatterShot: mk(0xfbbf24, 0xffffff),
  grenade: mk(0xf97316, 0xfde047),
  sonicBullet: mk(0xf97316, 0xfde047),
  // new heroes
  grappleHook: mk(0x94a3b8, 0x67e8f9),
  energyShield: mk(0x22d3ee, 0xcffafe),
  bloodSlash: mk(0xb91c1c, 0xfca5a5),
  demonRoar: mk(0x7f1d1d, 0xef4444),
  undying: mk(0xdc2626, 0xfca5a5),
  laserBlade: mk(0x14b8a6, 0xccfbf1),
  trapSnare: mk(0x2dd4bf, 0xf0fdfa),
  overload: mk(0x06b6d4, 0xfef08a),
  soulDrain: mk(0x84cc16, 0xecfccb),
  boneBurst: mk(0xd6d3d1, 0xfafaf9),
  soulCurse: mk(0x65a30d, 0xbef264),
  lightBeam: mk(0xfde047, 0xffffff),
  holySeal: mk(0xfde68a, 0xffffff),
  judgmentBeam: mk(0xfef08a, 0xffffff),
};

const cache = new Map<string, FxTheme | null>();

/** Theme of a skill from the first fx id in its data that has a palette (null when none). */
export function themeOfSkill(skillId: string): FxTheme | null {
  const hit = cache.get(skillId);
  if (hit !== undefined) return hit;
  let out: FxTheme | null = null;
  const ref = skillRefById(skillId);
  if (ref) {
    walkTree(ref.skill.actions, (n) => {
      if (!out && typeof n.fx === 'string') out = FX_THEME[n.fx] ?? null;
    });
  }
  cache.set(skillId, out);
  return out;
}

/** Theme for an fx name, else the skill's theme, else a palette built from `fallback`. */
export function themeFor(fx: string | undefined, skillId: string, fallback: number): FxTheme {
  return (fx ? FX_THEME[fx] : undefined) ?? themeOfSkill(skillId) ?? mk(fallback, 0xffffff);
}
