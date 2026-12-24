import { describe, expect, it } from 'vitest';
import { HEROES, RIFT_MAP, resolveCircle, type HeroDef } from '@rift/shared';
import { World } from './index';

/** How far a body may overlap a wall (px): separation pushes and corners are resolved over a few ticks. */
const SLACK = 2;

describe('walls', () => {
  it('no hero, minion, monster or summon walks through a wall during a bot match', () => {
    const w = new World({ map: RIFT_MAP, seed: 7, heroDefs: HEROES as Readonly<Record<string, HeroDef>> });
    const ids = Object.keys(HEROES).sort();
    for (let i = 0; i < 10; i++) {
      const h = w.addHero({ id: `bot_${i}`, team: i % 2 ? 'red' : 'blue', heroId: ids[i % ids.length]!, name: `Bot ${i}` });
      w.addBot(h.id);
    }
    const bad = new Set<string>();
    const kinds = new Set<string>();
    for (let t = 0; t < 20 * 100; t++) {
      w.step();
      for (const u of [...w.heroes.values(), ...w.summons.values(), ...w.npcs.values()]) {
        // Dashes and leaps may cross walls on purpose.
        if (u.dead || u.motion || ('structure' in u && u.structure)) continue;
        kinds.add(u.kind);
        const p = resolveCircle(w.grid, u.x, u.y, u.radius);
        if (Math.hypot(p.x - u.x, p.y - u.y) > SLACK) bad.add(`${u.kind} ${u.id} at ${Math.round(u.x)},${Math.round(u.y)}`);
      }
    }
    expect([...bad].slice(0, 5)).toEqual([]);
    expect([...kinds]).toEqual(expect.arrayContaining(['hero', 'minion', 'monster']));
  });
});
