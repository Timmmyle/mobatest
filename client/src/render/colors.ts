import type { Team, WorldId } from '@rift/shared';

export const TEAM_COLOR: Record<Team, number> = { blue: 0x3b82f6, red: 0xef4444 };
export const NEUTRAL_COLOR = 0x9ca3af;

/** Main color per world (GAME_DESIGN §1). */
export const WORLD_COLOR: Record<WorldId, number> = {
  light: 0xf2c94c,
  east: 0xc0392b,
  machine: 0x00e5ff,
  wild: 0x27ae60,
  abyss: 0x8e44ad,
};

const WORLDS: readonly WorldId[] = ['light', 'east', 'machine', 'wild', 'abyss'];

/** Fallback only (hash) for heroes without a HeroDef; real heroes use HeroDef.world via heroInfo. */
export function heroWorld(defId: string): WorldId {
  let h = 0;
  for (let i = 0; i < defId.length; i++) h = (h * 31 + defId.charCodeAt(i)) >>> 0;
  return WORLDS[h % WORLDS.length]!;
}

export function teamColor(team: Team | 'neutral'): number {
  return team === 'neutral' ? NEUTRAL_COLOR : TEAM_COLOR[team];
}

/** Tile colors by TileChar; minimap, and under the drawn tiles. */
export const TILE_COLORS: Record<string, string> = {
  '#': '#4a413a', // wall
  '.': '#a18a60', // lane / base floor
  ',': '#426631', // jungle grass
  '"': '#24381f', // bush
  '~': '#3a657e', // river
};

/** Multiply an 0xRRGGBB color by f (f<1 darker, f>1 lighter, clamped). */
export function shade(color: number, f: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((color >> 8) & 255) * f));
  const b = Math.min(255, Math.round((color & 255) * f));
  return (r << 16) | (g << 8) | b;
}

export function css(color: number): string {
  return '#' + color.toString(16).padStart(6, '0');
}
