/*
 * Small rectangular test map (30×20 tiles) used by sim/room tests and as the room fallback
 * while the real map (shared/src/map) is not available.
 *
 * Layout (tile coords): border walls, a 4×4 pillar at cols 13–16 / rows 8–11,
 * a vertical wall at col 22 rows 2–9, and two wall tiles touching only by a corner at
 * (6,4) and (7,5) to test diagonal tunneling.
 */
import { TILE, type MapDef, type Vec2 } from '@rift/shared';

const COLS = 30;
const ROWS = 20;

function buildTiles(): string[] {
  const g: string[][] = [];
  for (let r = 0; r < ROWS; r++) {
    const row: string[] = [];
    for (let c = 0; c < COLS; c++) {
      const border = r === 0 || c === 0 || r === ROWS - 1 || c === COLS - 1;
      row.push(border ? '#' : '.');
    }
    g.push(row);
  }
  const wall = (c: number, r: number) => {
    g[r]![c] = '#';
  };
  for (let r = 8; r <= 11; r++) for (let c = 13; c <= 16; c++) wall(c, r);
  for (let r = 2; r <= 9; r++) wall(22, r);
  wall(6, 4);
  wall(7, 5);
  return g.map((row) => row.join(''));
}

/** Tile center in world px. */
export const tileCenter = (c: number, r: number): Vec2 => ({ x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 });

export const TEST_MAP: MapDef = {
  id: 'test',
  tileSize: TILE,
  cols: COLS,
  rows: ROWS,
  tiles: buildTiles(),
  bases: {
    blue: {
      nexus: tileCenter(3, 16),
      fountain: tileCenter(2, 17),
      heroSpawns: [tileCenter(2, 15), tileCenter(3, 17), tileCenter(4, 16), tileCenter(5, 17), tileCenter(1, 15)],
      minionSpawn: { top: tileCenter(3, 13), mid: tileCenter(3, 13), bot: tileCenter(6, 16) },
    },
    red: {
      nexus: tileCenter(26, 3),
      fountain: tileCenter(27, 2),
      heroSpawns: [tileCenter(27, 4), tileCenter(26, 2), tileCenter(25, 3), tileCenter(24, 2), tileCenter(28, 4)],
      minionSpawn: { top: tileCenter(23, 3), mid: tileCenter(23, 3), bot: tileCenter(26, 6) },
    },
  },
  lanes: [
    {
      id: 'top',
      waypoints: {
        blue: [tileCenter(3, 13), tileCenter(3, 3), tileCenter(26, 3)],
        red: [tileCenter(23, 3), tileCenter(3, 3), tileCenter(3, 16)],
      },
    },
    {
      id: 'bot',
      waypoints: {
        blue: [tileCenter(6, 16), tileCenter(26, 16), tileCenter(26, 3)],
        red: [tileCenter(26, 6), tileCenter(26, 16), tileCenter(3, 16)],
      },
    },
  ],
  towers: [],
  camps: [],
};
