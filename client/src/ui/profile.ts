import type { Team } from '@rift/shared';

/** Player choices persisted between sessions (localStorage). */
export type TeamPref = Team | 'auto';

export interface Profile {
  name: string;
  heroId: string;
  team: TeamPref;
}

const KEY = 'rift.profile';
export const NAME_MAX = 16;
export const DEFAULT_NAME = 'Player';

/** Trims, collapses whitespace, caps the length; falls back to the default name. */
export function sanitizeName(raw: string): string {
  const s = raw.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
  return s || DEFAULT_NAME;
}

export function parseProfile(raw: string | null): Profile {
  const out: Profile = { name: DEFAULT_NAME, heroId: '', team: 'auto' };
  if (!raw) return out;
  try {
    const o = JSON.parse(raw) as Partial<Profile>;
    if (typeof o.name === 'string') out.name = sanitizeName(o.name);
    if (typeof o.heroId === 'string') out.heroId = o.heroId;
    if (o.team === 'blue' || o.team === 'red' || o.team === 'auto') out.team = o.team;
  } catch {
    /* corrupt entry: defaults */
  }
  return out;
}

export function loadProfile(): Profile {
  try {
    return parseProfile(localStorage.getItem(KEY));
  } catch {
    return parseProfile(null);
  }
}

export function saveProfile(patch: Partial<Profile>): Profile {
  const next = { ...loadProfile(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  return next;
}

/** True when the player has saved a profile before (used to leave the name box empty on first run). */
export function hasSavedProfile(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}
