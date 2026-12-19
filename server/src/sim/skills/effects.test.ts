/*
 * T3.1 integration tests – every EffectDef type and ValueDef field (ARCHITECTURE §6.4).
 */
import { describe, expect, it } from 'vitest';
import { mitigate, type EffectDef, type SkillDef } from '@rift/shared';
import { ROW_Y, damageTo, harness, heroDef, ofType, put, skill } from '../fixtures/skillKit';

const R = { x: 2000, y: ROW_Y };

/** Skill 1 = circle around the caster (r 600) applying `effects` to enemies; extra skills optional. */
function onEnemies(effects: EffectDef[], extra: Partial<SkillDef> = {}, more: Parameters<typeof heroDef>[1] = {}, id = 'h') {
  return heroDef(id, {
    ...more,
    skills: { 1: skill(1, [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: effects }], extra), ...more.skills },
  });
}

describe('damage', () => {
  it('physical / magic / true use armor / mr / nothing', () => {
    for (const [type, resist] of [
      ['physical', 'armor'],
      ['magic', 'mr'],
      ['true', null],
    ] as const) {
      const h = harness(onEnemies([{ type: 'damage', damageType: type, amount: { base: 200 } }]));
      h.cast(h.a, 1, R);
      expect(damageTo(h.events, 'b')).toBeCloseTo(resist ? mitigate(200, h.b.stats[resist]) : 200);
    }
  });

  it('scales by rank and by AD / AP / caster HP / target HP fields', () => {
    const h = harness(
      onEnemies([
        {
          type: 'damage',
          damageType: 'true',
          amount: { base: [10, 20, 30, 40], adRatio: 0.5, apRatio: 1, casterMaxHpPct: 0.01, targetMissingHpPct: 0.1, targetCurrentHpPct: 0.001 },
        },
      ]),
    );
    h.a.skillRanks = [3, 1, 1];
    h.a.stats = { ...h.a.stats, ad: 100, ap: 50 };
    h.b.hp = 900_000; // missing 100k
    h.cast(h.a, 1, R);
    const expected = 30 + 50 + 50 + 0.01 * 1e6 + 0.1 * 100_000 + 0.001 * 900_000;
    expect(damageTo(h.events, 'b')).toBeCloseTo(expected);
  });

  it('multiplierIf applies only when its condition holds; lastDamagePct drains', () => {
    const h = harness(
      onEnemies([
        { type: 'damage', damageType: 'true', amount: { base: 100 }, multiplierIf: [{ condition: { targetHpBelowPct: 0.3 }, multiplier: 2 }] },
        { type: 'heal', to: 'caster', amount: { lastDamagePct: 0.5 } },
      ]),
    );
    h.a.hp = 1000;
    h.cast(h.a, 1, R);
    expect(damageTo(h.events, 'b')).toBe(100);
    expect(h.a.hp).toBe(1050);
    h.b.hp = 100_000; // < 30%
    h.a.cooldownEnds = [0, 0, 0];
    h.cast(h.a, 1, R);
    expect(damageTo(h.events, 'b')).toBe(300);
  });
});

describe('heal / shield', () => {
  it('heal never exceeds max HP', () => {
    const h = harness(heroDef('h', { skills: { 1: skill(1, [{ kind: 'self', effects: [{ type: 'heal', amount: { base: 5e6 } }] }]) } }));
    h.a.hp = 10;
    h.cast(h.a, 1, R);
    expect(h.a.hp).toBe(h.a.stats.maxHp);
  });

  it('shield absorbs first (event.absorbed), same key replaces, soonest-expiring shield is used first, expires', () => {
    const h = harness(
      heroDef('h', {
        skills: {
          1: skill(1, [
            { kind: 'self', effects: [{ type: 'shield', key: 'k', amount: { base: 100 }, durationMs: 1000 }] },
            { kind: 'self', effects: [{ type: 'shield', key: 'k', amount: { base: 60 }, durationMs: 1000 }] },
            { kind: 'self', effects: [{ type: 'shield', key: 'long', amount: { base: 50 }, durationMs: 5000 }] },
          ]),
        },
      }),
      onEnemies([{ type: 'damage', damageType: 'true', amount: { base: 80 } }], {}, {}, 'hb'),
    );
    h.b.skillRanks = [1, 0, 0];
    h.cast(h.a, 1, R);
    expect(h.a.shields.map((s) => s.amount).sort()).toEqual([50, 60]);
    const hp = h.a.hp;
    const ev = ofType(h.cast(h.b, 1, { x: 0, y: ROW_Y }), 'damage').find((e) => e.data.targetId === 'a')!;
    expect(ev.data.absorbed).toBe(80);
    expect(h.a.hp).toBe(hp);
    expect(h.a.shields).toEqual([expect.objectContaining({ key: 'long', amount: 30 })]);
    h.run(100);
    expect(h.a.shields).toHaveLength(0);
  });
});

describe('dot / buff / mark', () => {
  it('dot ticks every tickMs for durationMs; same key + caster refreshes instead of stacking', () => {
    const h = harness(
      onEnemies([{ type: 'dot', key: 'burn', damageType: 'true', amountPerTick: { base: 10 }, tickMs: 500, durationMs: 2000 }], { cooldownMs: 0 }),
    );
    h.cast(h.a, 1, R);
    h.run(10); // 550 ms
    h.cast(h.a, 1, R); // refresh at ~550
    expect(h.b.dots).toHaveLength(1);
    h.run(60);
    // ticks at 500 (first), then the refreshed dot keeps its schedule (1000, 1500, 2000, 2500) until 550+2000
    expect(damageTo(h.events, 'b')).toBe(50);
  });

  it('buff flat / pct with stacks; expires', () => {
    const h = harness(
      heroDef('h', {
        skills: {
          1: skill(
            1,
            [
              {
                kind: 'self',
                effects: [
                  {
                    type: 'buff',
                    key: 'rage',
                    durationMs: 1000,
                    maxStacks: 2,
                    mods: [
                      { stat: 'ad', mode: 'flat', value: 10 },
                      { stat: 'moveSpeed', mode: 'pct', value: 0.1 },
                    ],
                  },
                ],
              },
            ],
            { cooldownMs: 0 },
          ),
        },
      }),
    );
    const ad = h.a.stats.ad;
    for (let i = 0; i < 3; i++) h.cast(h.a, 1, R);
    h.run(1);
    expect(h.a.buffs[0]!.stacks).toBe(2);
    expect(h.a.stats.ad).toBeCloseTo((ad + 20) * 1);
    expect(h.a.stats.moveSpeed).toBeCloseTo(340 * 1.2);
    h.run(25);
    expect(h.a.stats.ad).toBe(ad);
  });

  it('mark: stacks to maxStacks → atMaxStacks effects (consume); exclusive moves the mark', () => {
    const mark: EffectDef = {
      type: 'mark',
      markId: 'm',
      durationMs: 3000,
      maxStacks: 3,
      exclusive: true,
      atMaxStacks: { consume: true, effects: [{ type: 'damage', damageType: 'true', amount: { base: 99 } }] },
    };
    const h = harness(heroDef('h', { skills: { 1: skill(1, [{ kind: 'target', filter: { team: 'enemy' }, effects: [mark] }], { targeting: 'unit', castRange: 1000, cooldownMs: 0 }) } }));
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 700, ROW_Y + 300);
    h.cast(h.a, 1, { x: 700, y: ROW_Y }, 'b');
    h.cast(h.a, 1, { x: 700, y: ROW_Y }, 'b');
    expect(h.b.marks[0]!.stacks).toBe(2);
    h.cast(h.a, 1, c, 'c'); // exclusive: b loses it
    expect(h.b.marks).toHaveLength(0);
    h.cast(h.a, 1, c, 'c');
    h.cast(h.a, 1, c, 'c');
    expect(damageTo(h.events, 'c')).toBe(99);
    expect(c.marks).toHaveLength(0);
  });

  it('mark trackDamage + onExpire uses trackedDamagePct', () => {
    const h = harness(
      heroDef('h', {
        skills: {
          1: skill(1, [
            {
              kind: 'target',
              filter: { team: 'enemy' },
              effects: [
                { type: 'mark', markId: 'ov', durationMs: 1000, trackDamage: true, onExpire: [{ type: 'damage', damageType: 'true', amount: { trackedDamagePct: 0.5 } }] },
              ],
            },
          ], { targeting: 'unit', castRange: 1000 }),
          2: skill(2, [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'true', amount: { base: 200 } }] }]),
        },
      }),
    );
    h.cast(h.a, 1, { x: 700, y: ROW_Y }, 'b');
    h.cast(h.a, 2, R);
    h.run(25);
    expect(damageTo(h.events, 'b')).toBe(200 + 100);
  });
});

describe('cooldown / summon / recipients / conditions', () => {
  it("cooldown: 'others' reduce, explicit slot reset; always on the caster", () => {
    const h = harness(
      heroDef('h', {
        skills: {
          1: skill(1, [{ kind: 'self', effects: [{ type: 'cooldown', slots: 'others', reduceMs: 1000 }] }], { cooldownMs: 3000 }),
          2: skill(2, [{ kind: 'self', effects: [] }], { cooldownMs: 10000 }),
          3: skill(3, [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'cooldown', slots: [2], reset: true }] }], { cooldownMs: 10000 }),
        },
      }),
    );
    h.cast(h.a, 2, R);
    const t = h.w.timeMs;
    const end2 = h.a.cooldownEnds[1];
    h.cast(h.a, 1, R);
    expect(h.a.cooldownEnds[1]).toBe(end2 - 1000);
    expect(h.a.cooldownEnds[0]).toBeGreaterThan(t);
    h.cast(h.a, 3, R);
    expect(h.a.cooldownEnds[1]).toBeLessThanOrEqual(h.w.timeMs);
  });

  it('summon spawns allied units that attack the nearest enemy and expire', () => {
    const h = harness(
      heroDef('h', {
        summons: [
          {
            id: 'wolf',
            name: 'Wolf',
            stats: { maxHp: 300, ad: 40, ap: 0, armor: 0, mr: 0, attackSpeed: 2, attackRange: 40, moveSpeed: 400, cdr: 0, lifesteal: 0 },
            collisionRadius: 14,
            basicAttack: { type: 'melee', windupMs: 50 },
            ai: 'attackNearest',
          },
        ],
        skills: { 1: skill(1, [{ kind: 'self', effects: [{ type: 'summon', summonId: 'wolf', count: 2, durationMs: 3000, at: 'caster' }] }]) },
      }),
    );
    h.cast(h.a, 1, R);
    expect(h.w.summons.size).toBe(2);
    h.run(30);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    h.run(40);
    expect(h.w.summons.size).toBe(0);
  });

  it('to: caster / nearestAlly; condition blocks the effect', () => {
    const h = harness(
      onEnemies([
        { type: 'shield', to: 'caster', amount: { base: 10 }, durationMs: 1000, key: 'self' },
        { type: 'shield', to: { nearestAlly: { radius: 500, excludeSelf: true } }, amount: { base: 20 }, durationMs: 1000 },
        { type: 'damage', damageType: 'true', amount: { base: 5 }, condition: { targetKinds: ['minion'] } },
      ]),
    );
    const ally = h.w.addHero({ id: 'al', team: 'blue', heroClass: 'tank' });
    put(ally, 300);
    h.cast(h.a, 1, R);
    expect(h.a.shields[0]!.amount).toBe(10);
    expect(ally.shields[0]!.amount).toBe(20);
    expect(damageTo(h.events, 'b')).toBe(0);
  });
});
