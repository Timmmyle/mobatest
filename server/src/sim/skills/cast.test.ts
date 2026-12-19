/*
 * T3.1 – cast / levelSkill validation, cooldowns, unit targeting, dev commands.
 */
import { describe, expect, it } from 'vitest';
import { MAX_LEVEL, TICK_MS, ULT_UNLOCK_LEVELS, cooldownAfterCdr, heroStatsAtLevel } from '@rift/shared';
import { ROW_Y, damageTo, harness, heroDef, ofType, put, skill } from '../fixtures/skillKit';
import { BONUS_SKILL_POINTS } from '../tuning';

const R = { x: 2000, y: ROW_Y };
const hit = { type: 'damage' as const, damageType: 'true' as const, amount: { base: 10 } };

function def() {
  return heroDef('h', {
    skills: {
      1: skill(1, [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [hit] }], { cooldownMs: [4000, 3000, 2000, 1000] }),
      2: skill(2, [{ kind: 'target', filter: { team: 'enemy' }, effects: [hit] }], { targeting: 'unit', castRange: 400 }),
      3: skill(3, [{ kind: 'self', effects: [] }], { cooldownMs: 60000, castTimeMs: 300 }),
    },
  });
}

describe('levelSkill', () => {
  it('level 1 starts with 1 point (GD §4): one skill at rank 1; ult locked until level 4', () => {
    const h = harness(def());
    h.a.skillRanks = [0, 0, 0];
    expect(h.a.skillPoints).toBe(1 + BONUS_SKILL_POINTS);
    for (const slot of [3, 1, 2, 1] as const) h.w.enqueueLevelSkill('a', { slot });
    h.run(1);
    expect(h.a.skillRanks).toEqual([1, 0, 0]);
    expect(h.a.skillPoints).toBe(0);
    h.w.devSetLevel('a', { level: ULT_UNLOCK_LEVELS[0] });
    h.run(1);
    expect(h.a.skillPoints).toBe(ULT_UNLOCK_LEVELS[0]! + BONUS_SKILL_POINTS - 1);
    h.w.enqueueLevelSkill('a', { slot: 3 });
    h.w.enqueueLevelSkill('a', { slot: 3 }); // rank 2 needs level 8
    h.run(1);
    expect(h.a.skillRanks[2]).toBe(1);
  });

  it('rejects malformed payloads', () => {
    const h = harness(def());
    expect(h.w.enqueueLevelSkill('a', { slot: 4 })).toBe('invalid');
    expect(h.w.enqueueLevelSkill('a', null)).toBe('invalid');
    expect(h.w.enqueueCast('a', { slot: 1 })).toBe('invalid');
    expect(h.w.enqueueCast('a', { slot: 1, point: { x: NaN, y: 0 } })).toBe('invalid');
    expect(h.w.enqueueCast('zz', { slot: 1, point: R })).toBe('unknownHero');
  });
});

describe('cast validation', () => {
  it('notLearned / cooldown fail without starting the cooldown; success starts the ranked cooldown with cdr', () => {
    const h = harness(def());
    h.a.skillRanks = [0, 1, 1];
    h.cast(h.a, 1, R);
    expect(ofType(h.events, 'castFailed').map((e) => e.data.reason)).toEqual(['notLearned']);
    h.a.skillRanks = [2, 1, 1];
    h.a.stats = { ...h.a.stats, cdr: 0.2 };
    h.run(1);
    const t = h.w.timeMs;
    h.cast(h.a, 1, R);
    expect(h.a.cooldownEnds[0]).toBe(t + cooldownAfterCdr(3000, 0.2));
    h.cast(h.a, 1, R);
    expect(ofType(h.events, 'castFailed').map((e) => e.data.reason)).toEqual(['notLearned', 'cooldown']);
    expect(damageTo(h.events, 'b')).toBe(10);
  });

  it('unit targeting: targetId, else nearest to the cursor within 120 px; none / out of range → noTarget', () => {
    const h = harness(def());
    h.cast(h.a, 2, { x: 1500, y: ROW_Y });
    expect(ofType(h.events, 'castFailed')[0]!.data.reason).toBe('noTarget');
    expect(h.a.cooldownEnds[1]).toBe(0);
    put(h.b, 900); // edge distance 456 > castRange 400
    h.cast(h.a, 2, { x: 900, y: ROW_Y }, 'b');
    expect(ofType(h.events, 'castFailed')[1]!.data.reason).toBe('noTarget');
    put(h.b, 700);
    h.cast(h.a, 2, { x: 790, y: ROW_Y });
    expect(damageTo(h.events, 'b')).toBe(10);
  });

  it('a dead hero cannot cast; busy while dashing', () => {
    const h = harness(
      heroDef('h', {
        skills: {
          1: skill(1, [{ kind: 'dash', to: 'aim', distance: 600, speed: 600 }]),
          2: skill(2, [{ kind: 'self', effects: [] }]),
        },
      }),
    );
    h.cast(h.a, 1, R);
    h.cast(h.a, 2, R);
    expect(ofType(h.events, 'castFailed')[0]!.data.reason).toBe('busy');
    h.a.dead = true;
    h.a.cooldownEnds = [0, 0, 0];
    h.cast(h.a, 2, R);
    expect(ofType(h.events, 'castFailed')[1]!.data.reason).toBe('dead');
  });

  it('casting cancels a basic-attack windup but keeps the lock', () => {
    const h = harness(def());
    put(h.b, 450);
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.run(2);
    expect(h.a.windupEndsAt).toBeGreaterThan(0);
    h.cast(h.a, 3, R); // cast time 300 ms: no attack meanwhile
    expect(h.a.windupEndsAt).toBe(0);
    expect(h.a.casting).not.toBeNull();
    expect(h.a.attackTargetId).toBe('b');
  });
});

describe('dev commands', () => {
  it('devTeleport moves to the nearest free spot; devSetLevel sets stats; devResetCooldowns', () => {
    const h = harness(def());
    expect(h.w.devTeleport('a', { x: 14 * 48, y: 9 * 48 })).toBe('ok'); // inside the pillar
    expect(h.a.x === 14 * 48 && h.a.y === 9 * 48).toBe(false);
    expect(h.w.devTeleport('a', { x: 'a' })).toBe('invalid');
    h.w.devSetLevel('a', { level: 99 });
    expect(h.a.level).toBe(MAX_LEVEL);
    h.run(1);
    expect(h.a.stats.ad).toBe(heroStatsAtLevel('fighter', MAX_LEVEL).ad);
    h.cast(h.a, 3, R);
    expect(h.a.cooldownEnds[2]).toBeGreaterThan(h.w.timeMs);
    h.w.devResetCooldowns('a');
    expect(h.a.cooldownEnds).toEqual([0, 0, 0]);
    expect(TICK_MS).toBe(50);
  });
});
