/*
 * Camps on the real map: whatever wall a monster was dragged behind, once its attacker is dead or gone
 * it gets home, heals and can be killed again (it used to stay wedged and invulnerable forever).
 */
import { JUNGLE_LEASH_RANGE, RIFT_MAP, circleHitsWall } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import type { SimNpc } from '../types';
import { World } from '../World';
import { resetCamp } from './jungle';

const SEC = 20;

function mk() {
  const w = new World({ map: RIFT_MAP, seed: 5, minions: false });
  const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'marksman' });
  for (let i = 0; i < 600 * SEC && w.camps.some((c) => c.alive.length === 0); i++) w.step();
  expect(w.camps.every((c) => c.alive.length > 0)).toBe(true);
  const run = (n: number) => {
    for (let i = 0; i < n; i++) w.step();
    w.drainEvents();
  };
  return { w, a, run };
}

const hit = (w: World, m: SimNpc) =>
  w.queueDamage({ sourceId: 'a', targetId: m.id, amount: 50, damageType: 'true', isBasicAttack: false });

const expectHome = (m: SimNpc) => {
  expect(m.monster!.returning, m.monster!.campId).toBe(false);
  expect(m.invulnerable, m.monster!.campId).toBe(false);
  expect(m.hp).toBe(m.stats.maxHp);
  expect(Math.hypot(m.x - m.monster!.homeX, m.y - m.monster!.homeY)).toBeLessThan(2);
};

describe('monsters never stay stuck behind walls', () => {
  it('every camp walks home from every direction inside its leash', () => {
    const { w, run } = mk();
    for (let k = 0; k < 8; k++) {
      for (const camp of w.camps) {
        for (const id of camp.alive) {
          const m = w.npcs.get(id)!;
          for (let d = JUNGLE_LEASH_RANGE - 20; d > 0; d -= 24) {
            const x = camp.x + Math.cos((k * Math.PI) / 4) * d;
            const y = camp.y + Math.sin((k * Math.PI) / 4) * d;
            if (circleHitsWall(w.grid, x, y, m.radius)) continue;
            m.x = x;
            m.y = y;
            break;
          }
        }
        resetCamp(w, camp);
      }
      run(12 * SEC);
      for (const camp of w.camps) for (const id of camp.alive) expectHome(w.npcs.get(id)!);
    }
  });

  it('attacker walks far away or dies: the boss goes home and is killable again', () => {
    for (const how of ['leaves', 'dies'] as const) {
      const { w, a, run } = mk();
      const camp = w.camps.find((c) => c.def.kind === 'boss')!;
      const boss = w.npcs.get(camp.alive[0]!)!;
      a.stats.maxHp = a.baseStats.maxHp = a.hp = 1e6;
      a.x = camp.x + 420;
      a.y = camp.y - 60;
      hit(w, boss);
      run(2 * SEC);
      expect(boss.hp).toBeLessThan(boss.stats.maxHp);
      if (how === 'leaves') {
        a.x = RIFT_MAP.bases.blue.fountain.x;
        a.y = RIFT_MAP.bases.blue.fountain.y;
      } else w.queueDamage({ sourceId: boss.id, targetId: a.id, amount: 1e9, damageType: 'true', isBasicAttack: false });
      run(15 * SEC);
      expectHome(boss);
      const hp = boss.hp;
      if (how === 'leaves') {
        hit(w, boss);
        run(1);
        expect(boss.hp).toBeLessThan(hp);
      }
    }
  });
});
