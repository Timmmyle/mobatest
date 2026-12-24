import type { Team } from '@rift/shared';

export interface BoxSpec {
  /** Footprint width / depth (world px) and height above it. w x (h + d) is the size of the drawn building. */
  w: number;
  d: number;
  h: number;
}

export const TOWER: BoxSpec = { w: 60, d: 40, h: 104 };
export const NEXUS: BoxSpec = { w: 156, d: 100, h: 134 };

export function specOf(kind: 'tower' | 'nexus'): BoxSpec {
  return kind === 'nexus' ? NEXUS : TOWER;
}

/** Environment picture of a building (see envArt.ts). */
export function structureFile(kind: 'tower' | 'nexus', team: Team | 'neutral', dead: boolean): string {
  return dead ? `${kind}_ruin` : `${kind}_${team === 'red' ? 'red' : 'blue'}`;
}
