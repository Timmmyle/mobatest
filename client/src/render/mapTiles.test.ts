import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RIFT_MAP } from '@rift/shared';
import { ENV_FILES, unitArt } from './envFiles';
import { bordersOf, findTrees, inBase, tileAt } from './mapTiles';

const at = (rows: string[]) => (c: number, r: number): boolean => rows[r]?.[c] === ',';

describe('map tiles', () => {
  it('cuts a staircase bank diagonally, without tufts between the cuts', () => {
    const other = at(['.,,,,', '..,,,', '...,,', '....,', '.....']);
    expect(bordersOf(1, 1, other)).toEqual({ edges: [], diags: ['ne'], corners: [] });
    expect(bordersOf(1, 2, other)).toEqual({ edges: [], diags: [], corners: [] });
  });

  it('uses edges on straight sides and a tuft in an inner corner', () => {
    expect(bordersOf(1, 1, at([',,,', '...', '...'])).edges).toEqual(['n']);
    expect(bordersOf(1, 1, at([',..', '...', '...'])).corners).toEqual(['nw']);
    expect(bordersOf(1, 1, at([',,,', '...', ',,,']))).toEqual({ edges: ['n', 's'], diags: [], corners: [] });
  });

  it('grows trees only where the crown hides nothing but wall', () => {
    const trees = findTrees(RIFT_MAP);
    expect(trees.length).toBeGreaterThan(20);
    for (const t of trees) for (let r = t.r - 2; r <= t.r; r++) for (const c of [t.c - 1, t.c]) expect(tileAt(RIFT_MAP, c, r)).toBe('#');
  });

  it('knows the base rooms', () => {
    expect([inBase(RIFT_MAP, 2, 77), inBase(RIFT_MAP, 15, 64), inBase(RIFT_MAP, 77, 2)]).toEqual([true, true, true]);
    expect([inBase(RIFT_MAP, 5, 63), inBase(RIFT_MAP, 16, 74), inBase(RIFT_MAP, 40, 40)]).toEqual([false, false, false]);
  });
});

describe('environment pictures', () => {
  it('are all in the public folder', () => {
    const root = new URL('../../public/env/', import.meta.url);
    for (const [group, files] of Object.entries(ENV_FILES)) for (const f of files) expect(existsSync(new URL(`${group}/${f}.png`, root)), f).toBe(true);
  });

  it('cover every minion, monster and herald', () => {
    const all = [...ENV_FILES.minions!, ...ENV_FILES.monsters!];
    const ids = ['mon_thu_da_lon', 'mon_thu_da_nho', 'mon_quy_nham_thach', 'mon_linh_thach_lam', 'mon_boss_vet_nut'];
    const units = [
      ...ids.map((defId) => unitArt({ kind: 'monster', defId, team: 'neutral' })),
      ...(['blue', 'red'] as const).flatMap((team) => [unitArt({ kind: 'minion', defId: 'melee', team }), unitArt({ kind: 'minion', defId: 'ranged', team }), unitArt({ kind: 'herald', defId: 'herald', team })]),
    ];
    for (const u of units) expect([all.includes(u!.front), all.includes(u!.back)]).toEqual([true, true]);
  });
});
