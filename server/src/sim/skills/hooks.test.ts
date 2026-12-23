/*
 * T3.1 – passive hooks (PassiveDef.hooks / statMods / auras, SkillDef.hooks) and class traits.
 */
import { describe, expect, it } from 'vitest';
import { CLASS_TRAITS, mitigate } from '@rift/shared';
import { ROW_Y, damageTo, harness, heroDef, ofType, put, skill } from '../fixtures/skillKit';
import { tileCenter } from '../fixtures/testMap';

const R = { x: 2000, y: ROW_Y };
const nuke = (base: number) => skill(1, [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'true', amount: { base } }] }], { cooldownMs: 0 });

describe('hooks', () => {
  it('onBasicAttack everyNth + damageMult (3rd hit ×1.5)', () => {
    const h = harness(heroDef('h', { passive: { hooks: [{ on: 'onBasicAttack', everyNth: 3, damageMult: 1.5 }] } }));
    put(h.b, 450);
    h.b.stats = { ...h.b.stats, armor: 0 };
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.run(90);
    const hits = ofType(h.events, 'damage').filter((e) => e.data.sourceId === 'a').map((e) => Math.round(e.data.amount));
    expect(hits.slice(0, 3)).toEqual([62, 62, 93]);
  });

  it('onBasicHit effects (everyNth stun) and onBeforeDamage damagePerMarkStack', () => {
    const h = harness(
      heroDef('h', {
        passive: {
          hooks: [
            { on: 'onBasicHit', effects: [{ type: 'mark', markId: 'hunt', durationMs: 4000, maxStacks: 5 }] },
            { on: 'onBasicHit', everyNth: 2, effects: [{ type: 'status', status: 'stun', durationMs: 300 }] },
            { on: 'onBeforeDamage', source: 'skill', damagePerMarkStack: { markId: 'hunt', pct: 0.1 } },
          ],
        },
        skills: { 1: nuke(100) },
      }),
    );
    put(h.b, 450);
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.run(45); // ~3 attacks at 0.7/s → 2 marks after 2 hits, stun on the 2nd
    const stacks = h.b.marks.find((m) => m.markId === 'hunt')!.stacks;
    expect(stacks).toBeGreaterThanOrEqual(2);
    expect(ofType(h.events, 'damage').length).toBeGreaterThanOrEqual(2);
    const before = damageTo(h.events, 'b');
    h.w.enqueueStopAttack('a');
    h.run(1);
    const s2 = h.b.marks.find((m) => m.markId === 'hunt')!.stacks;
    h.cast(h.a, 1, R);
    expect(damageTo(h.events, 'b') - before).toBeCloseTo(100 * (1 + 0.1 * s2));
  });

  it('onSkillHit fires per hit; oncePerCast only once per cast', () => {
    const h = harness(
      heroDef('h', {
        passive: {
          hooks: [
            { on: 'onSkillHit', effects: [{ type: 'dot', key: 'burn', damageType: 'true', amountPerTick: { targetMaxHpPct: 0.001 }, tickMs: 1000, durationMs: 3000 }] },
            { on: 'onSkillHit', oncePerCast: true, effects: [{ type: 'heal', to: 'caster', amount: { base: 7 } }] },
          ],
        },
        skills: { 1: nuke(10) },
      }),
    );
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 650, ROW_Y + 80);
    h.a.hp = 100;
    h.cast(h.a, 1, R);
    expect(h.b.dots).toHaveLength(1);
    expect(c.dots).toHaveLength(1);
    expect(h.a.hp).toBe(107);
    h.run(25);
    expect(damageTo(h.events, 'b')).toBeCloseTo(10 + 1000); // 0.1% of 1e6
  });

  it('onKill (skill hook while learned) resets a cooldown; onDamaged; onUnitDeathNearby', () => {
    const h = harness(
      heroDef('h', {
        passive: {
          hooks: [
            { on: 'onDamaged', cooldownMs: 1000, effects: [{ type: 'shield', to: 'caster', amount: { base: 5 }, durationMs: 2000 }] },
            { on: 'onUnitDeathNearby', radius: 800, unitFilter: { team: 'enemy' }, effects: [{ type: 'heal', to: 'caster', amount: { base: 33 } }] },
          ],
        },
        skills: {
          1: skill(1, [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'true', amount: { base: 5000 } }] }], {
            cooldownMs: 9000,
            hooks: [{ on: 'onKill', condition: { targetKinds: ['hero'] }, effects: [{ type: 'cooldown', slots: [1], reset: true }] }],
          }),
        },
      }),
      undefined,
      { fragile: true },
    );
    h.a.stats = { ...h.a.stats, maxHp: 1e6 };
    h.a.hp = 1000;
    h.b.stats = { ...h.b.stats, ad: 10 };
    put(h.b, 450);
    h.w.enqueueAttack('b', { targetId: 'a' });
    h.run(12);
    expect(h.a.shields.length).toBe(1);
    h.cast(h.a, 1, R);
    expect(h.b.dead).toBe(true);
    expect(h.a.cooldownEnds[0]).toBeLessThanOrEqual(h.w.timeMs);
    expect(h.a.hp).toBeGreaterThanOrEqual(1000 - 20 + 33);
  });

  it('onTick with casterStationaryMs; onEnterBush; statMods casterInJungle; auras', () => {
    const h = harness(
      heroDef('h', {
        passive: {
          hooks: [
            { on: 'onTick', intervalMs: 500, condition: { casterStationaryMs: 2000 }, effects: [{ type: 'shield', key: 'rock', to: 'caster', amount: { base: 40 }, durationMs: 1000 }] },
            { on: 'onEnterBush', effects: [{ type: 'buff', key: 'bush', durationMs: 1000, to: 'caster', mods: [{ stat: 'ad', mode: 'flat', value: 5 }] }] },
          ],
          statMods: [{ stat: 'moveSpeed', mode: 'pct', value: 0.15, condition: { casterInJungle: true } }],
          auras: [{ radius: 500, filter: { team: 'ally', includeSelf: false }, mods: [{ stat: 'armor', mode: 'flat', value: 10 }] }],
        },
      }),
    );
    const ally = h.w.addHero({ id: 'al', team: 'blue', heroClass: 'fighter' });
    put(ally, 500);
    h.run(30);
    expect(h.a.shields).toHaveLength(0); // not stationary for 2 s yet
    h.run(15);
    expect(h.a.shields[0]?.key).toBe('rock');
    expect(ally.stats.armor).toBe(30 + 10);
    expect(h.a.stats.armor).toBe(30);
    put(h.a, tileCenter(25, 14).x); // jungle tile
    h.run(1);
    expect(h.a.inJungle).toBe(true);
    expect(h.a.stats.moveSpeed).toBeCloseTo(340 * 1.15);
    expect(ally.stats.armor).toBe(30);
    put(h.a, tileCenter(21, 16).x, tileCenter(21, 16).y); // bush
    h.run(1);
    expect(h.a.inBush).toBe(true);
    expect(h.a.buffs.some((b) => b.key === 'bush')).toBe(true);
  });
});

describe('class traits', () => {
  it('assassin: +20% move speed after 3 s out of combat', () => {
    const h = harness(heroDef('h', { heroClass: 'assassin' }));
    h.run(1);
    expect(h.a.stats.moveSpeed).toBeCloseTo(350 * (1 + CLASS_TRAITS.assassin.moveSpeedPct));
    put(h.b, 450);
    h.w.enqueueAttack('b', { targetId: 'a' });
    h.run(15);
    // the hit also slows for a moment: wait until it is over, still in combat
    h.w.enqueueStopAttack('b');
    h.run(12);
    expect(h.a.stats.moveSpeed).toBe(350);
  });

  it('mage: a skill hit on a hero takes 0.5 s off the other skills once per cast', () => {
    const h = harness(
      heroDef('h', {
        heroClass: 'mage',
        skills: {
          1: skill(1, [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'magic', amount: { base: 10 } }] }]),
          2: skill(2, [{ kind: 'self', effects: [] }], { cooldownMs: 10000 }),
        },
      }),
    );
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 650, ROW_Y + 80);
    h.cast(h.a, 2, R);
    const end2 = h.a.cooldownEnds[1];
    const t1 = h.w.timeMs;
    h.cast(h.a, 1, R);
    expect(h.a.cooldownEnds[1]).toBe(end2 - CLASS_TRAITS.mage.skillHitCdReduceMs);
    expect(h.a.cooldownEnds[0]).toBe(t1 + 5000);
    expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(10, h.b.stats.mr));
  });
});
