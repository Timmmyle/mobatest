import { VISION_RADIUS, type MapDef, type Team } from '@rift/shared';
import type { Snapshot } from '../net';

export interface VisionSource {
  x: number;
  y: number;
  r: number;
}

/** Fountain vision radius (GAME_DESIGN: fountain 1000, same as towers). */
const FOUNTAIN_VISION = VISION_RADIUS.tower;

/**
 * Circles the own team can see, from what the snapshot contains: living allied heroes, minions / herald / summons,
 * allied towers and nexus, and the own fountain. Display only (the server is the source of truth for what is
 * actually sent), so this does not need to match the server to the pixel.
 */
export function visionSources(snap: Snapshot, myTeam: Team, map: MapDef): VisionSource[] {
  const out: VisionSource[] = [];
  for (const h of snap.heroes) {
    if (h.team === myTeam && !h.dead) out.push({ x: h.x, y: h.y, r: VISION_RADIUS.hero });
  }
  for (const u of snap.units) {
    if (u.team !== myTeam || u.dead) continue;
    if (u.kind === 'minion' || u.kind === 'herald' || u.kind === 'summon') out.push({ x: u.x, y: u.y, r: VISION_RADIUS.minion });
    else if (u.kind === 'tower' || u.kind === 'nexus') out.push({ x: u.x, y: u.y, r: VISION_RADIUS.tower });
  }
  const f = map.bases[myTeam].fountain;
  out.push({ x: f.x, y: f.y, r: FOUNTAIN_VISION });
  return out;
}

/** True when a circle of radius `margin` around (x, y) can touch the given vision circle. */
export function inVision(sources: readonly VisionSource[], x: number, y: number, margin = 0): boolean {
  for (const s of sources) {
    const dx = x - s.x;
    const dy = y - s.y;
    const r = s.r + margin;
    if (dx * dx + dy * dy <= r * r) return true;
  }
  return false;
}
