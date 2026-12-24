import type { EntityView } from '../net';

/** Drawn environment (see art/ENVIRONMENT.md). 1 art pixel = 1.5 world px, like the heroes: a 32 px tile is 48 world px. */
export const ENV_SCALE = 1.5;

const DIRS = ['n', 's', 'w', 'e'] as const;
const CORNERS = ['nw', 'ne', 'sw', 'se'] as const;
const each = (base: string, ends: readonly (string | number)[]): string[] => ends.map((e) => `${base}_${e}`);
const TEAMS = ['blue', 'red'] as const;
const VIEWS = ['front', 'back'] as const;
const shore = (k: string): string[] => [...each(`${k}_edge`, DIRS), ...each(`${k}_corner`, CORNERS), ...each(`${k}_diag`, CORNERS)];

export const ENV_FILES: Readonly<Record<string, readonly string[]>> = {
  ground: [
    ...each('grass', [1, 2, 3, 4]), ...each('path', [1, 2, 3, 4]), ...each('base', [1, 2]), ...each('water', [1, 2, 3]), 'bush_floor',
    ...shore('path'), ...shore('water'), ...each('fountain', TEAMS),
  ],
  rocks: [
    ...each('top', [1, 2, 3, 4, 5]), ...each('face', [1, 2, 3, 4, 5]), ...each('edge', DIRS), 'rubble',
  ],
  plants: [
    'tree_1', 'tree_2', 'tree_pine', 'tree_dead', ...each('bush', [1, 2, 3]), ...each('tuft', [1, 2]), 'flower_white', 'flower_yellow',
    'mushroom', ...each('stone', [1, 2]), 'log', 'reed', 'lily', 'crystal_shard',
  ],
  minions: [
    ...['melee', 'ranged'].flatMap((k) => VIEWS.flatMap((v) => each(`${k}_${v}`, TEAMS))), ...each('bolt', TEAMS),
  ],
  monsters: [
    ...['stonebeast_big', 'stonebeast_small', 'lava_demon', 'crystal_golem', 'rift_dragon'].flatMap((k) => each(k, VIEWS)),
    ...VIEWS.flatMap((v) => each(`herald_${v}`, TEAMS)),
  ],
  buildings: [...each('tower', [...TEAMS, 'ruin']), ...each('nexus', [...TEAMS, 'ruin']), ...each('tower_bolt', TEAMS)],
};

/** One picture per view of a minion, monster or herald. Sizes in art pixels. */
export interface UnitArt {
  front: string;
  back: string;
  /** Row of the soles / canvas height. */
  originY: number;
  w: number;
  h: number;
  /** Art px to world px. */
  scale: number;
  /** Hovers instead of walking. */
  floats?: boolean;
}

const unit = (name: string, feetY: number, canvasH: number, w: number, h: number, floats = false): UnitArt => ({
  front: `${name}_front`, back: `${name}_back`, originY: feetY / canvasH, w, h, scale: ENV_SCALE, floats,
});
const MONSTERS: Readonly<Record<string, UnitArt>> = {
  mon_thu_da_lon: unit('stonebeast_big', 60, 64, 44, 42),
  mon_thu_da_nho: unit('stonebeast_small', 44, 48, 26, 26),
  mon_quy_nham_thach: unit('lava_demon', 74, 80, 58, 60),
  mon_linh_thach_lam: unit('crystal_golem', 74, 80, 58, 64, true),
  mon_boss_vet_nut: unit('rift_dragon', 144, 152, 150, 130),
};

/** Lane minions are drawn larger than their art so that they stay readable in a wave. */
const MINION_SIZE = 1.35;

/** Picture set of a unit, or null when it has none (heroes, summons, unknown monsters). */
export function unitArt(e: Pick<EntityView, 'kind' | 'defId' | 'team'>): UnitArt | null {
  if (e.kind === 'monster' || e.kind === 'boss') return MONSTERS[e.defId] ?? null;
  if (e.team === 'neutral') return null;
  const side = (u: UnitArt): UnitArt => ({ ...u, front: `${u.front}_${e.team}`, back: `${u.back}_${e.team}` });
  if (e.kind === 'minion') return { ...side(unit(e.defId === 'ranged' ? 'ranged' : 'melee', 44, 48, 18, 24)), scale: ENV_SCALE * MINION_SIZE };
  if (e.kind === 'herald') return side(unit('herald', 66, 72, 66, 56));
  return null;
}
