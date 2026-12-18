import type { MapDef } from '@rift/shared';

/** Small stand-in map used until shared RIFT_MAP exists. */
const COLS = 60;
const ROWS = 40;
const rows: string[] = [];
for (let r = 0; r < ROWS; r++) {
  let s = '';
  for (let c = 0; c < COLS; c++) {
    if (r === 0 || c === 0 || r === ROWS - 1 || c === COLS - 1) s += '#';
    else if (r > 16 && r < 24 && c % 15 > 4 && c % 15 < 9) s += '#';
    else if (r === 8 || r === 31) s += '.';
    else if (c > 27 && c < 33) s += '~';
    else if ((r + c) % 11 === 0 && r % 5 === 0) s += '"';
    else if (r < 12 || r > 27) s += ',';
    else s += '.';
  }
  rows.push(s);
}

export const DEV_MAP: MapDef = {
  id: 'dev',
  tileSize: 48,
  cols: COLS,
  rows: ROWS,
  tiles: rows,
  bases: {
    blue: {
      nexus: { x: 4 * 48, y: 35 * 48 },
      fountain: { x: 5 * 48, y: 34 * 48 },
      heroSpawns: [{ x: 6 * 48, y: 33 * 48 }, { x: 7 * 48, y: 34 * 48 }, { x: 6 * 48, y: 35 * 48 }],
      minionSpawn: { top: { x: 8 * 48, y: 31 * 48 }, bot: { x: 8 * 48, y: 33 * 48 } },
    },
    red: {
      nexus: { x: 55 * 48, y: 4 * 48 },
      fountain: { x: 54 * 48, y: 5 * 48 },
      heroSpawns: [{ x: 53 * 48, y: 6 * 48 }, { x: 52 * 48, y: 5 * 48 }, { x: 53 * 48, y: 4 * 48 }],
      minionSpawn: { top: { x: 51 * 48, y: 8 * 48 }, bot: { x: 51 * 48, y: 6 * 48 } },
    },
  },
  lanes: [],
  towers: [],
  camps: [],
};
