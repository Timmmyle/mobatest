import type { MapDef } from '@rift/shared';

/** Small stand-in map (80x80, three lanes, diagonal river) used only when the shared RIFT_MAP is unavailable. */
const SIZE = 80;
const rows: string[] = [];
for (let r = 0; r < SIZE; r++) {
  let s = '';
  for (let c = 0; c < SIZE; c++) {
    const edge = r === 0 || c === 0 || r === SIZE - 1 || c === SIZE - 1;
    if (edge) s += '#';
    else if (Math.abs(r - c) <= 3) s += '~'; // river, top-left -> bottom-right
    else if (r <= 6 || c <= 6 || r >= SIZE - 7 || c >= SIZE - 7) s += '.'; // top / left / bottom / right lanes
    else if (Math.abs(r + c - (SIZE - 1)) <= 3) s += '.'; // mid lane (anti-diagonal)
    else if (r > 30 && r < 36 && c > 10 && c < 14) s += '#';
    else if ((r + c) % 11 === 0 && r % 5 === 0) s += '"';
    else s += ',';
  }
  rows.push(s);
}

const T = 48;
export const DEV_MAP: MapDef = {
  id: 'dev',
  tileSize: T,
  cols: SIZE,
  rows: SIZE,
  tiles: rows,
  bases: {
    blue: {
      nexus: { x: 5 * T, y: 74 * T },
      fountain: { x: 6 * T, y: 73 * T },
      heroSpawns: [{ x: 8 * T, y: 72 * T }, { x: 9 * T, y: 73 * T }, { x: 8 * T, y: 74 * T }],
      minionSpawn: { top: { x: 6 * T, y: 68 * T }, mid: { x: 10 * T, y: 70 * T }, bot: { x: 12 * T, y: 73 * T } },
    },
    red: {
      nexus: { x: 74 * T, y: 5 * T },
      fountain: { x: 73 * T, y: 6 * T },
      heroSpawns: [{ x: 71 * T, y: 7 * T }, { x: 70 * T, y: 6 * T }, { x: 71 * T, y: 5 * T }],
      minionSpawn: { top: { x: 67 * T, y: 6 * T }, mid: { x: 69 * T, y: 9 * T }, bot: { x: 73 * T, y: 11 * T } },
    },
  },
  lanes: [],
  towers: [],
  camps: [],
};
