import type { Team, Vec2 } from './common';

/**
 * Tile chars of MapDef.tiles.
 * '#' wall, '.' floor (lane/base), ',' jungle floor, '"' bush (walkable, hides units),
 * '~' river (walkable floor, visual only).
 */
export type TileChar = '#' | '.' | ',' | '"' | '~';

/** Lane id. 'mid' = diagonal lane between the bases; the neutral river is not a lane. */
export type LaneId = 'top' | 'mid' | 'bot';

/** One team's base. */
export interface BaseDef {
  nexus: Vec2;
  /** Fountain center (heal + shop zone). */
  fountain: Vec2;
  /** Hero spawn points (TEAM_SIZE). */
  heroSpawns: readonly Vec2[];
  /** Minion spawn point per lane. */
  minionSpawn: Record<LaneId, Vec2>;
}

/** Tower placement. */
export interface TowerPlacement {
  id: string;
  team: Team;
  lane: LaneId | 'base';
  tier: 'outer' | 'inner' | 'nexus';
  pos: Vec2;
}

/** Jungle camp placement; campDefId references a JungleCampDef. */
export interface CampPlacement {
  id: string;
  campDefId: string;
  pos: Vec2;
  /** Monster spawn spots (one per monster); default all at pos. */
  spawns?: readonly Vec2[];
}

/** Lane path. Each team's minions walk their own waypoint list (from own base to enemy nexus). */
export interface LaneDef {
  id: LaneId;
  waypoints: Record<Team, readonly Vec2[]>;
}

/**
 * Static map data (filled by the map agent in shared/src/map/).
 * World px = tile index × tileSize. tiles[row][col], row 0 at top.
 */
export interface MapDef {
  id: string;
  tileSize: number;
  cols: number;
  rows: number;
  /** rows strings of length cols, chars from TileChar. */
  tiles: readonly string[];
  bases: Record<Team, BaseDef>;
  lanes: readonly LaneDef[];
  towers: readonly TowerPlacement[];
  camps: readonly CampPlacement[];
}
