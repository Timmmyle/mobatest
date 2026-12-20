// ASCII preview of the Rift map. Run: npx tsx tools/map/preview.ts [--small]
// Legend: # wall, . lane/base floor (3 lanes: top, mid diagonal, bot), , jungle floor, ~ neutral river, " bush,
//         T tower, N nexus, J jungle camp, B boss, F fountain.
import { RIFT_MAP } from '../../shared/src/map/index';
import type { MapDef } from '../../shared/src/types/map';

export function renderAscii(map: MapDef): string[] {
  const g = map.tiles.map((r) => r.split(''));
  const put = (p: { x: number; y: number }, ch: string): void => {
    const c = Math.floor(p.x / map.tileSize);
    const r = Math.floor(p.y / map.tileSize);
    if (g[r]?.[c] !== undefined) g[r]![c] = ch;
  };
  for (const team of ['blue', 'red'] as const) {
    put(map.bases[team].fountain, 'F');
    put(map.bases[team].nexus, 'N');
  }
  for (const t of map.towers) put(t.pos, 'T');
  for (const c of map.camps) put(c.pos, c.campDefId === 'boss' ? 'B' : 'J');
  return g.map((r) => r.join(''));
}

/** Halve resolution: each 2x2 block shows its most "important" symbol. */
export function shrink(lines: string[]): string[] {
  const prio = 'NBTJF"~.,#';
  const out: string[] = [];
  for (let r = 0; r < lines.length; r += 2) {
    let s = '';
    for (let c = 0; c < lines[r]!.length; c += 2) {
      const cells = [lines[r]![c], lines[r]![c + 1], lines[r + 1]?.[c], lines[r + 1]?.[c + 1]].filter(
        (x): x is string => x !== undefined,
      );
      cells.sort((a, b) => prio.indexOf(a) - prio.indexOf(b));
      s += cells[0];
    }
    out.push(s);
  }
  return out;
}

if (process.argv[1] && /preview\.ts$/.test(process.argv[1].replace(/\\/g, '/'))) {
  const lines = renderAscii(RIFT_MAP);
  console.log((process.argv.includes('--small') ? shrink(lines) : lines).join('\n'));
}
