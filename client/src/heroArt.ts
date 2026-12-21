/*
 * Hero cards on the landing page: data model built from HeroDef (data driven, no per-hero code) and the art layout
 * produced by tools/capture/heroCards.ts (portrait + one animation strip per skill, captured in the real game).
 */
import { HEROES, type HeroDef, type SkillDef, type WorldId } from '@rift/shared';
import { CLASS_LABEL, CLASS_ORDER, CLASS_TRAIT_TEXT, DIFFICULTY_LABEL, WORLD_LABEL } from './ui/roster';
import { fmtScalar } from './ui/skillText';

/** Strip layout shared with the capture tool. */
export const HERO_ART = {
  frames: 8,
  frameW: 400,
  frameH: 225,
  /** Capture spacing and playback time per frame. */
  frameMs: 140,
  /** Last frame stays this long before the strip loops. */
  holdMs: 700,
  portrait: 128,
} as const;

export const heroPortraitUrl = (heroId: string): string => `/heroes/${heroId}/portrait.png`;
export const skillStripUrl = (heroId: string, slot: number): string => `/heroes/${heroId}/skill${slot}.jpg`;

/** Same hues as render/colors.ts WORLD_COLOR, as CSS. */
export const WORLD_CSS: Record<WorldId, string> = {
  light: '#f2c94c',
  east: '#c0392b',
  machine: '#00e5ff',
  wild: '#27ae60',
  abyss: '#8e44ad',
};

const TARGETING_LABEL: Record<SkillDef['targeting'], string> = {
  direction: 'Bắn theo hướng',
  point: 'Chọn vùng',
  unit: 'Chọn mục tiêu',
  self: 'Lên bản thân',
};

export interface SkillCard {
  slot: number;
  name: string;
  description: string;
  /** "Hồi chiêu 6 / 5.5 / 5 / 4.5 giây · Bắn theo hướng" */
  meta: string;
  isUltimate: boolean;
}

export interface HeroCard {
  id: string;
  name: string;
  title: string;
  role: string;
  world: string;
  difficulty: string;
  color: string;
  classTrait: string;
  passive: { name: string; description: string };
  skills: SkillCard[];
}

export function skillCard(def: SkillDef): SkillCard {
  const cd = fmtScalar(def.cooldownMs, 0, 1000, 1);
  return {
    slot: def.slot,
    name: def.name,
    description: def.description,
    meta: `Hồi chiêu ${cd} giây · ${TARGETING_LABEL[def.targeting]}`,
    isUltimate: def.slot === 3,
  };
}

export function heroCard(h: HeroDef): HeroCard {
  return {
    id: h.id,
    name: h.name,
    title: h.title,
    role: CLASS_LABEL[h.heroClass],
    world: WORLD_LABEL[h.world],
    difficulty: DIFFICULTY_LABEL[h.difficulty],
    color: WORLD_CSS[h.world],
    classTrait: CLASS_TRAIT_TEXT[h.heroClass],
    passive: { name: h.passive.name, description: h.passive.description },
    skills: h.skills.map(skillCard),
  };
}

/** Every hero, sorted by role (tank first) then name. */
export function heroCards(heroes: Readonly<Record<string, HeroDef>> = HEROES): HeroCard[] {
  return Object.values(heroes)
    .slice()
    .sort((a, b) => CLASS_ORDER.indexOf(a.heroClass) - CLASS_ORDER.indexOf(b.heroClass) || a.name.localeCompare(b.name))
    .map(heroCard);
}

/** Frame to show `elapsedMs` into a strip's playback loop (plays through, holds the last frame, loops). */
export function stripFrameAt(elapsedMs: number, frames: number = HERO_ART.frames): number {
  const play = frames * HERO_ART.frameMs;
  const t = Math.max(0, elapsedMs) % (play + HERO_ART.holdMs);
  return Math.min(frames - 1, Math.floor(t / HERO_ART.frameMs));
}
