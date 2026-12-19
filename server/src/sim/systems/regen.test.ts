/*
 * HP regeneration (Stats.hpRegen, HP/s) and "out of combat" healing hooks.
 * Regen runs in the economy step (12): living heroes and summons, capped at maxHp, no heal event.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { CLASS_BASE_STATS, ITEMS, heroStatsAtLevel, type HeroClass, type ItemDef } from '@rift/shared';
import { ROW_Y, harness, heroDef, ofType, put } from '../fixtures/skillKit';
import { applyEffects } from '../skills/effects';

const added: string[] = [];
/** Registers a temporary shop item (removed after each test). */
function tempItem(def: ItemDef): void {
  (ITEMS as Record<string, ItemDef>)[def.id] = def;
  added.push(def.id);
}
afterEach(() => {
  for (const id of added.splice(0)) delete (ITEMS as Record<string, ItemDef>)[id];
});

describe('hpRegen stat', () => {
  it('class base + growth per level (GAME_DESIGN §4)', () => {
    const want: Record<HeroClass, [number, number]> = {
      tank: [2.0, 0.25],
      fighter: [1.6, 0.2],
      assassin: [1.2, 0.15],
      mage: [1.0, 0.12],
      marksman: [1.0, 0.12],
    };
    for (const [cls, [base, growth]] of Object.entries(want) as [HeroClass, [number, number]][]) {
      expect(CLASS_BASE_STATS[cls].base.hpRegen).toBe(base);
      expect(heroStatsAtLevel(cls, 1).hpRegen).toBeCloseTo(base, 9);
      expect(heroStatsAtLevel(cls, 5).hpRegen).toBeCloseTo(base + 4 * growth, 9);
    }
  });

  it('heals hpRegen per second while alive, never above max HP, without heal events', () => {
    const h = harness(heroDef('t', { heroClass: 'tank' }), undefined, { regen: true, fragile: true });
    put(h.a, 700, ROW_Y);
    put(h.b, 1200, ROW_Y + 150);
    h.run(1);
    expect(h.a.stats.hpRegen).toBe(2);
    h.a.hp = 100;
    const ev = h.run(20); // 1 s
    expect(h.a.hp).toBeCloseTo(102, 6);
    expect(ofType(ev, 'heal').filter((e) => e.data.targetId === 'a')).toHaveLength(0);
    h.a.hp = h.a.stats.maxHp - 0.01;
    h.run(2);
    expect(h.a.hp).toBe(h.a.stats.maxHp);
    // dead: nothing
    h.a.dead = true;
    h.a.hp = 0;
    h.a.respawnAt = 1e12;
    h.run(10);
    expect(h.a.hp).toBe(0);
  });

  it('buffs and items add hpRegen (flat / pct like other stats)', () => {
    const h = harness(heroDef('t', { heroClass: 'tank' }), undefined, { regen: true, fragile: true });
    put(h.a, 700, ROW_Y);
    put(h.b, 1200, ROW_Y + 150);
    applyEffects(
      h.w,
      [{ type: 'buff', key: 'r', durationMs: 60_000, mods: [{ stat: 'hpRegen', mode: 'flat', value: 10 }] }],
      { casterId: 'a', team: 'blue', skillId: 'x', slot: 0, rank: 1, dir: { x: 1, y: 0 }, point: { x: 0, y: 0 }, targetId: '', castId: 0, source: 'passive' },
      h.a,
    );
    tempItem({ id: 't_regen', name: 'r', description: 'r', cost: 100, stats: { hpRegen: 5 } });
    h.a.items[0] = 't_regen';
    h.run(1);
    expect(h.a.stats.hpRegen).toBeCloseTo(2 + 10 + 5, 9);
    h.a.hp = 100;
    h.run(20);
    expect(h.a.hp).toBeCloseTo(117, 6);
  });

  it('item passive "regen out of combat": onTick + casterNotDamagedMs (any damage source resets it)', () => {
    tempItem({
      id: 't_ooc',
      name: 'ooc',
      description: 'ooc',
      cost: 100,
      stats: {},
      passive: {
        id: 't_ooc_p',
        name: 'p',
        description: 'p',
        hooks: [{ on: 'onTick', intervalMs: 1000, condition: { casterNotDamagedMs: 3000 }, effects: [{ type: 'heal', amount: { casterMaxHpPct: 0.05 } }] }],
      },
    });
    const h = harness(heroDef('t', { heroClass: 'tank' }), undefined, { fragile: true });
    const f = h.w.map.bases.blue.fountain;
    put(h.a, f.x, f.y);
    h.a.gold = 1000;
    h.w.enqueueBuy('a', { itemId: 't_ooc' });
    h.run(1);
    expect(h.a.items).toContain('t_ooc');
    put(h.a, 700, ROW_Y);
    put(h.b, 1200, ROW_Y + 150);
    const max = h.a.stats.maxHp;
    h.a.hp = max * 0.5;
    // damage from a non-hero source (minion / tower / unknown) counts as "in combat" too
    h.w.queueDamage({ sourceId: 'ghost', targetId: 'a', amount: 1, damageType: 'true', isBasicAttack: false });
    h.run(1);
    const start = h.a.hp;
    h.run(40); // 2 s: still in combat
    expect(h.a.hp).toBe(start);
    h.run(40); // t ≈ 4 s after the hit: 1 heal (interval 1 s)
    expect(h.a.hp).toBeGreaterThanOrEqual(start + max * 0.05 - 1e-6);
    expect(h.a.hp).toBeLessThanOrEqual(start + max * 0.1 + 1e-6);
  });
});
