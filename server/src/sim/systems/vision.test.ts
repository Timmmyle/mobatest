/*
 * System 14 – vision (fog of war, bushes, stealth): integration through World.step().
 * Real map without structures / jungle so only heroes and fountains give vision.
 */
import { describe, expect, it } from 'vitest';
import { HEROES, RIFT_MAP, TILE, VISION_RADIUS, type HeroDef } from '@rift/shared';
import { World } from '../World';
import { BUSH_ATTACK_REVEAL_MS } from '../tuning';
import { buildBushIds } from './vision';

const px = (c: number, r: number) => ({ x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 });

function setup(opts: { structures?: boolean } = {}) {
  const w = new World({
    map: RIFT_MAP,
    seed: 3,
    heroDefs: HEROES as Readonly<Record<string, HeroDef>>,
    structures: opts.structures ?? false,
    campDefs: {},
  });
  const blue = w.addHero({ id: 'b', team: 'blue', heroId: 'aldric' });
  const red = w.addHero({ id: 'r', team: 'red', heroId: 'pyra' });
  return { w, blue, red };
}

function place(w: World, id: string, p: { x: number; y: number }): void {
  const h = w.heroes.get(id)!;
  h.x = p.x;
  h.y = p.y;
}

describe('vision system', () => {
  it('fog: an enemy outside every vision radius is hidden, inside one it is seen', () => {
    const { w, blue, red } = setup();
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(false);
    expect(w.vision.canSeeUnit('red', blue)).toBe(false);
    expect(w.vision.canSeeUnit('blue', blue)).toBe(true); // own team always
    // middle of the jungle, far from both fountains
    const mid = px(45, 20);
    place(w, 'b', mid);
    place(w, 'r', { x: mid.x + VISION_RADIUS.hero - 50, y: mid.y });
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(true);
    expect(w.vision.canSeeUnit('red', blue)).toBe(true);
    place(w, 'r', { x: mid.x + VISION_RADIUS.hero + 80, y: mid.y });
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(false);
    // dead heroes give no vision
    place(w, 'r', { x: mid.x + 400, y: mid.y });
    blue.dead = true;
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(false);
  });

  it('enemy towers / nexus are always visible; minions and towers give vision', () => {
    const { w, red } = setup({ structures: true });
    w.step();
    const redTowers = [...w.npcs.values()].filter((n) => n.team === 'red' && (n.kind === 'tower' || n.kind === 'nexus'));
    expect(redTowers.length).toBeGreaterThan(0);
    for (const t of redTowers) expect(w.vision.canSeeUnit('blue', t)).toBe(true);
    // next to a blue tower (but far from blue heroes / fountain): seen thanks to the tower
    const tower = [...w.npcs.values()].find((n) => n.team === 'blue' && n.kind === 'tower')!;
    place(w, 'b', RIFT_MAP.bases.blue.fountain);
    place(w, 'r', { x: tower.x, y: tower.y - VISION_RADIUS.tower + 100 });
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(true);
  });

  it('stealth hides an enemy even in plain sight', () => {
    const { w, red } = setup();
    const mid = px(45, 20);
    place(w, 'b', mid);
    place(w, 'r', { x: mid.x + 200, y: mid.y });
    red.statuses.push({ type: 'stealth', endsAt: w.timeMs + 5000, sourceId: 'r', power: 0, key: '' });
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(false);
    red.statuses = [];
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(true);
  });

  it('bush: hidden from outside, seen from the same bush or from very close; attacking reveals for 1s', () => {
    const { w, red } = setup();
    const ids = buildBushIds(RIFT_MAP);
    // bush "near the blue buff": tiles cols 16–17, rows 48–50 (open jungle floor east of it)
    const inBush = px(17, 49);
    expect(ids[49 * RIFT_MAP.cols + 17]).toBeGreaterThanOrEqual(0);
    expect(ids[49 * RIFT_MAP.cols + 16]).toBe(ids[49 * RIFT_MAP.cols + 17]); // one connected bush
    place(w, 'r', inBush);
    place(w, 'b', { x: inBush.x + 300, y: inBush.y }); // well inside vision radius, outside the bush
    w.step();
    expect(w.heroes.get('r')!.inBush).toBe(true);
    expect(w.vision.canSeeUnit('blue', red)).toBe(false);
    // the hider still sees the outside
    expect(w.vision.canSeeUnit('red', w.heroes.get('b')!)).toBe(true);

    // other tile of the same bush → seen
    place(w, 'b', px(16, 49));
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(true);

    // right next to the bush, outside it (< BUSH_REVEAL_RANGE) → seen
    place(w, 'b', { x: inBush.x + 80, y: inBush.y });
    w.step();
    expect(w.heroes.get('b')!.inBush).toBe(false);
    expect(w.vision.canSeeUnit('blue', red)).toBe(true);

    // back out: hidden again; the bush point itself is not visible either
    place(w, 'b', { x: inBush.x + 300, y: inBush.y });
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(false);
    expect(w.vision.canSeePoint('blue', inBush.x, inBush.y)).toBe(false);
    expect(w.vision.canSeePoint('blue', inBush.x + 200, inBush.y)).toBe(true);

    // red hits blue from the bush → revealed for BUSH_ATTACK_REVEAL_MS
    w.queueDamage({ sourceId: 'r', targetId: 'b', amount: 10, damageType: 'physical', isBasicAttack: false });
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(true);
    for (let t = 0; t < BUSH_ATTACK_REVEAL_MS / 50 + 1; t++) w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(false);
    // a dot does not reveal
    w.queueDamage({ sourceId: 'r', targetId: 'b', amount: 10, damageType: 'magic', isBasicAttack: false, kind: 'dot' });
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(false);
  });

  it('nearsight caps the hero vision radius', () => {
    const { w, blue, red } = setup();
    const mid = px(45, 20);
    place(w, 'b', mid);
    place(w, 'r', { x: mid.x + 500, y: mid.y });
    blue.statuses.push({ type: 'nearsight', endsAt: w.timeMs + 5000, sourceId: 'r', power: 300, key: '' });
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(false);
    blue.statuses = [];
    w.step();
    expect(w.vision.canSeeUnit('blue', red)).toBe(true);
  });

  it('neutral monsters are seen only in vision; a removed unit answers from the last update', () => {
    const w = new World({ map: RIFT_MAP, seed: 3, heroDefs: HEROES as Readonly<Record<string, HeroDef>>, structures: false });
    w.addHero({ id: 'b', team: 'blue', heroId: 'aldric' });
    for (const c of w.camps) c.spawnAt = 0;
    for (let i = 0; i < 3; i++) w.step();
    const monsters = [...w.npcs.values()].filter((n) => n.team === 'neutral');
    expect(monsters.length).toBeGreaterThan(0);
    const m = monsters[0]!;
    place(w, 'b', RIFT_MAP.bases.blue.fountain);
    w.step();
    const far = Math.hypot(m.x - RIFT_MAP.bases.blue.fountain.x, m.y - RIFT_MAP.bases.blue.fountain.y) > VISION_RADIUS.hero;
    if (far) expect(w.vision.canSeeUnit('blue', m)).toBe(false);
    place(w, 'b', { x: m.x + 150, y: m.y });
    w.step();
    expect(w.vision.canSeeUnit('blue', m)).toBe(true);
    // the unit disappears (death): still "seen" for events of this tick
    w.npcs.delete(m.id);
    w.step();
    expect(w.vision.canSeeId('blue', m.id, w)).toBe(true);
    w.step();
    expect(w.vision.canSeeId('blue', m.id, w)).toBe(false);
  });
});
