import { describe, expect, it } from 'vitest';
import { HEROES, ITEMS, RIFT_MAP, type HeroDef } from '@rift/shared';
import { World } from './World';
import { PRACTICE_RESPAWN_MS, PracticeMode } from './practice';
import { grantXp } from './systems/progression';

function setup(enemy = 'gorrum') {
  const w = new World({ map: RIFT_MAP, seed: 3, heroDefs: HEROES as Readonly<Record<string, HeroDef>> });
  const p = new PracticeMode(w);
  const me = w.addHero({ id: 'me', team: 'blue', heroId: 'aldric' });
  const foe = p.start(me, enemy);
  const run = (sec: number, each?: () => void): void => {
    for (let t = 0; t < sec * 20; t++) {
      w.step();
      p.afterStep();
      w.drainEvents();
      each?.();
    }
  };
  return { w, p, me, foe, run };
}
const minionCount = (w: World): number => [...w.npcs.values()].filter((n) => n.minion).length;

describe('practice mode', () => {
  it('buys and sells anywhere without touching the gold; XP does nothing', () => {
    const { w, me, run } = setup();
    const gold = me.gold;
    const dear = Object.values(ITEMS).sort((a, b) => b.cost - a.cost)[0]!;
    expect(dear.cost).toBeGreaterThan(gold);
    w.enqueueBuy('me', { itemId: dear.id });
    run(0.1);
    expect(me.items[0]).toBe(dear.id);
    w.enqueueSell('me', { slot: 0 });
    run(0.1);
    expect(me.items[0]).toBe('');
    expect(me.gold).toBe(gold);
    grantXp(w, me, 5000);
    expect(me.level).toBe(1);
  });

  it('levels: up keeps the learned ranks, down gives all points back, HP is full', () => {
    const { w, p, me, run } = setup();
    p.handle({ type: 'level', who: 'me', level: 4 });
    for (const slot of [1, 1, 3]) w.enqueueLevelSkill('me', { slot });
    run(0.1);
    expect(me.skillRanks).toEqual([2, 0, 1]);
    p.handle({ type: 'level', who: 'me', level: 10 });
    run(0.1);
    expect([me.skillRanks, me.skillPoints]).toEqual([[2, 0, 1], 7]);
    me.hp = 5;
    p.handle({ type: 'level', who: 'me', level: 2 });
    run(0.1);
    expect([me.skillRanks, me.skillPoints]).toEqual([[0, 0, 0], 2]);
    expect(me.hp).toBe(me.stats.maxHp);
  });

  it('a still enemy never moves, comes back fast to its spot after dying, and can be brought', () => {
    const { w, p, me, foe, run } = setup();
    const at = { x: foe.x, y: foe.y };
    run(5);
    expect({ x: foe.x, y: foe.y }).toEqual(at);
    expect([me.hp, minionCount(w)]).toEqual([me.stats.maxHp, 0]);
    w.queueDamage({ sourceId: 'me', targetId: foe.id, amount: 1e6, damageType: 'true', source: 'basic' } as never);
    run(0.1);
    expect(foe.dead).toBe(true);
    run(PRACTICE_RESPAWN_MS / 1000 + 0.2);
    expect(foe.dead).toBe(false);
    expect(Math.hypot(foe.x - at.x, foe.y - at.y)).toBeLessThan(5);
    w.devTeleport('me', { x: me.x - 400, y: me.y + 400 });
    p.handle({ type: 'bring' });
    expect(Math.hypot(foe.x - me.x, foe.y - me.y)).toBeLessThan(400);
  });

  it('a fighting enemy attacks the player; switched off it stands still again; waves start and clear', () => {
    const { w, p, me, foe, run } = setup();
    p.handle({ type: 'fight', on: true });
    let low = me.hp;
    run(8, () => { low = Math.min(low, me.hp); });
    expect(low).toBeLessThan(me.stats.maxHp);
    p.handle({ type: 'fight', on: false });
    run(0.5);
    const at = { x: foe.x, y: foe.y };
    run(3);
    expect(Math.hypot(foe.x - at.x, foe.y - at.y)).toBeLessThan(5);
    p.handle({ type: 'minions', on: true });
    run(0.2);
    expect(minionCount(w)).toBeGreaterThan(0);
    p.handle({ type: 'minions', on: false });
    expect(minionCount(w)).toBe(0);
  });
});
