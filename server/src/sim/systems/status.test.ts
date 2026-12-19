/*
 * T3.1 integration tests – statuses (stun, airborne, root, slow, silence, knockback, pull, taunt,
 * stealth, undying, untargetable) and the tank tenacity trait.
 */
import { describe, expect, it } from 'vitest';
import { CLASS_TRAITS, type EffectDef, type InputMsg, type StatusType } from '@rift/shared';
import { ROW_Y, damageTo, harness, heroDef, ofType, put, skill } from '../fixtures/skillKit';
import { applyStatus } from '../skills/effects';
import type { SimHero } from '../types';
import type { World } from '../World';

const R = { x: 2000, y: ROW_Y };


/** a's skill 1 = circle r600 on enemies applying `e`; skill 2 = dash 200; skill 3 = self shield. */
function caster(e: EffectDef[]) {
  return heroDef('h', {
    skills: {
      1: skill(1, [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: e }], { cooldownMs: 0 }),
      2: skill(2, [{ kind: 'dash', to: 'aim', distance: 200, speed: 2000 }], { cooldownMs: 0 }),
      3: skill(3, [{ kind: 'self', effects: [{ type: 'shield', amount: { base: 1 }, durationMs: 100 }] }], { cooldownMs: 0 }),
    },
  });
}

function give(w: World, h: SimHero, type: StatusType, ms: number, power = 0, src = 'x'): void {
  applyStatus(w, h, type, ms, { sourceId: src, sourceTeam: h.team === 'blue' ? 'red' : 'blue', power });
}

function walk(w: World, h: SimHero, x: number, y: number): void {
  const msg: InputMsg = { seq: h.lastQueuedSeq + 1, move: { x, y }, aim: { x: h.x + x * 100, y: h.y + y * 100 } };
  w.enqueueInput(h.id, msg);
}

describe('hard CC', () => {
  it('stun blocks movement, attacks and casts (castFailed stunned, no cooldown); ends on time', () => {
    const h = harness(caster([]));
    give(h.w, h.a, 'stun', 1000);
    walk(h.w, h.a, 1, 0);
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.cast(h.a, 1, R);
    expect(h.a.x).toBe(400);
    expect(ofType(h.events, 'castFailed').map((e) => [e.data.reason, e.onlyTo])).toEqual([['stunned', 'a']]);
    expect(h.a.cooldownEnds[0]).toBe(0);
    put(h.b, 450); // in melee range
    h.run(15);
    expect(damageTo(h.events, 'b')).toBe(0);
    h.run(10);
    expect(h.a.statuses).toHaveLength(0);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0); // attacks resume
  });

  it('airborne behaves like stun', () => {
    const h = harness(caster([]));
    give(h.w, h.a, 'airborne', 500);
    h.cast(h.a, 3, R);
    expect(ofType(h.events, 'castFailed')[0]!.data.reason).toBe('stunned');
  });

  it('root blocks movement and dash/blink skills (rooted) but not other casts or attacks', () => {
    const h = harness(caster([]));
    give(h.w, h.a, 'root', 1000);
    walk(h.w, h.a, 1, 0);
    h.cast(h.a, 2, R);
    expect(h.a.x).toBe(400);
    expect(ofType(h.events, 'castFailed')[0]!.data.reason).toBe('rooted');
    h.cast(h.a, 3, R);
    expect(h.a.shields).toHaveLength(1);
  });

  it('silence blocks casts but not attacks', () => {
    const h = harness(caster([]));
    give(h.w, h.a, 'silence', 1000);
    put(h.b, 450);
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.cast(h.a, 3, R);
    expect(ofType(h.events, 'castFailed')[0]!.data.reason).toBe('silenced');
    h.run(10);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
  });
});

describe('slow', () => {
  it('several slows do not add up: the strongest applies; expiry restores speed', () => {
    const h = harness(caster([]));
    give(h.w, h.b, 'slow', 1000, 0.2, 's1');
    give(h.w, h.b, 'slow', 500, 0.5, 's2');
    give(h.w, h.b, 'slow', 1000, 0.3, 's3');
    h.run(1);
    expect(h.b.stats.moveSpeed).toBeCloseTo(340 * 0.5);
    h.run(10); // 0.5 expired → 0.3 strongest
    expect(h.b.stats.moveSpeed).toBeCloseTo(340 * 0.7);
    h.run(10);
    expect(h.b.stats.moveSpeed).toBe(340);
  });

  it('re-applying from the same source refreshes (no second instance)', () => {
    const h = harness(caster([{ type: 'status', status: 'slow', power: 0.3, durationMs: 1000 }]));
    h.cast(h.a, 1, R);
    h.cast(h.a, 1, R);
    expect(h.b.statuses.filter((s) => s.type === 'slow')).toHaveLength(1);
  });
});

describe('knockback / pull', () => {
  it('knockback pushes away from the origin by `distance`, stopped by walls', () => {
    const h = harness(caster([{ type: 'status', status: 'knockback', distance: 200, durationMs: 300 }]));
    h.cast(h.a, 1, R);
    expect(h.b.statuses.some((s) => s.type === 'knockback')).toBe(true);
    h.run(10);
    expect(h.b.x).toBeCloseTo(900, 0);
    expect(h.b.statuses.some((s) => s.type === 'knockback')).toBe(false);
  });

  it('pull drags toward the caster (stops touching); blocks movement while moving', () => {
    const h = harness(caster([{ type: 'status', status: 'pull', durationMs: 0 }]));
    h.cast(h.a, 1, R);
    walk(h.w, h.b, 1, 0);
    h.run(10);
    expect(h.b.x - h.a.x).toBeCloseTo(h.a.radius + h.b.radius, -1);
  });
});

describe('taunt', () => {
  it('forces the basic-attack lock on the taunter, blocks WASD and casts', () => {
    const h = harness(caster([]), heroDef('v', { skills: { 1: skill(1, [{ kind: 'self', effects: [] }]) } }));
    h.b.skillRanks = [1, 0, 0];
    const c = h.w.addHero({ id: 'c', team: 'blue', heroClass: 'fighter' });
    put(c, 1000);
    h.w.enqueueAttack('b', { targetId: 'c' });
    h.run(1);
    give(h.w, h.b, 'taunt', 1000, 0, 'a');
    walk(h.w, h.b, 0, 1);
    h.cast(h.b, 1, R);
    expect(h.b.attackTargetId).toBe('a');
    expect(h.b.y).toBe(ROW_Y);
    expect(ofType(h.events, 'castFailed')[0]!.data.reason).toBe('stunned');
    h.run(20);
    expect(damageTo(h.events, 'a')).toBeGreaterThan(0);
    expect(damageTo(h.events, 'c')).toBe(0);
  });
});

describe('stealth / undying / untargetable', () => {
  it('stealth: enemies cannot lock it; attacking breaks it', () => {
    const h = harness(caster([]));
    give(h.w, h.b, 'stealth', 2000, 0, 'b');
    h.b.statuses[0]!.sourceId = 'b';
    put(h.b, 450);
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.run(5);
    expect(h.a.attackTargetId).toBe('');
    h.w.enqueueAttack('b', { targetId: 'a' });
    h.run(12); // windup 30% of 1/0.7 s
    expect(damageTo(h.events, 'a')).toBeGreaterThan(0);
    expect(h.b.statuses.some((s) => s.type === 'stealth')).toBe(false);
  });

  it('undying keeps HP at 1', () => {
    const h = harness(caster([{ type: 'damage', damageType: 'true', amount: { base: 5000 } }]));
    h.b.stats = { ...h.b.stats, maxHp: 1000 };
    h.b.hp = 1000;
    h.run(1);
    give(h.w, h.b, 'undying', 1000, 0, 'b');
    h.cast(h.a, 1, R);
    expect(h.b.hp).toBe(1);
    expect(h.b.dead).toBe(false);
  });

  it('untargetable units are not hit by skills and ignore damage', () => {
    const h = harness(caster([{ type: 'damage', damageType: 'true', amount: { base: 50 } }]));
    h.b.statuses.push({ type: 'untargetable', endsAt: 5000, sourceId: 'b', power: 0, key: '' });
    h.cast(h.a, 1, R);
    expect(damageTo(h.events, 'b')).toBe(0);
  });
});

describe('tenacity (tank trait)', () => {
  it('enemy CC on a tank lasts 15% less; not on others; own statuses unchanged', () => {
    const tank = heroDef('t', { heroClass: 'tank' });
    const h = harness(caster([{ type: 'status', status: 'stun', durationMs: 1000 }]), tank);
    const f = h.w.addHero({ id: 'f', team: 'red', heroClass: 'fighter' });
    put(f, 750, ROW_Y + 60);
    const t0 = h.w.timeMs;
    h.cast(h.a, 1, R);
    const stunB = h.b.statuses.find((s) => s.type === 'stun')!;
    const stunF = f.statuses.find((s) => s.type === 'stun')!;
    expect(stunB.endsAt - t0).toBeCloseTo(1000 * (1 - CLASS_TRAITS.tank.ccReduction));
    expect(stunF.endsAt - t0).toBe(1000);
  });
});

describe('channel / cast time interrupts', () => {
  it('CC during cast time cancels the cast but the cooldown is spent', () => {
    const h = harness(
      heroDef('h', {
        skills: { 1: skill(1, [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'true', amount: { base: 10 } }] }], { castTimeMs: 300 }) },
      }),
    );
    h.cast(h.a, 1, R);
    expect(h.a.casting).not.toBeNull();
    give(h.w, h.a, 'stun', 200);
    h.run(10);
    expect(h.a.casting).toBeNull();
    expect(damageTo(h.events, 'b')).toBe(0);
    expect(h.a.cooldownEnds[0]).toBeGreaterThan(h.w.timeMs);
    // without CC the cast lands after castTimeMs and the caster could not move meanwhile
    const h2 = harness(
      heroDef('h', {
        skills: { 1: skill(1, [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'true', amount: { base: 10 } }] }], { castTimeMs: 300 }) },
      }),
    );
    h2.cast(h2.a, 1, R);
    walk(h2.w, h2.a, -1, 0);
    h2.run(5);
    expect(h2.a.x).toBe(400);
    expect(damageTo(h2.events, 'b')).toBe(0);
    h2.run(2);
    expect(damageTo(h2.events, 'b')).toBe(10);

  });
});
