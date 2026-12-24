/*
 * T3.1 – scenario tests for the 3 sample heroes with the real registry (shared/src/heroes).
 * Numbers are read from the HeroDefs so content can rebalance without breaking these tests.
 */
import { describe, expect, it } from 'vitest';
import { HEROES, mitigate, scalarAt, type EffectDef, type HeroDef } from '@rift/shared';
import { ROW_Y, damageTo, harness, ofType, put } from './fixtures/skillKit';
import { tileCenter } from './fixtures/testMap';

const R = { x: 2000, y: ROW_Y };
const aldric = HEROES['aldric']!;
const pyra = HEROES['pyra']!;
const elara = HEROES['elara']!;

function firstDamage(list: readonly EffectDef[] | undefined): Extract<EffectDef, { type: 'damage' }> {
  const d = list?.find((e) => e.type === 'damage');
  if (!d || d.type !== 'damage') throw new Error('no damage effect');
  return d;
}

function actionsOf(def: HeroDef, slot: 1 | 2 | 3) {
  return def.skills[slot - 1].actions;
}

describe('Aldric', () => {
  it('1 – cone after its cast time, physical damage (base + AD ratio)', () => {
    const h = harness(aldric);
    put(h.b, 600);
    h.cast(h.a, 1, R);
    expect(damageTo(h.events, 'b')).toBe(0); // cast time 150 ms
    h.run(4);
    const cone = actionsOf(aldric, 1)[0]!;
    if (cone.kind !== 'cone') throw new Error('expected cone');
    const d = firstDamage(cone.onHit);
    const raw = scalarAt(d.amount.base!, 1) + scalarAt(d.amount.adRatio!, 1) * h.a.stats.ad;
    expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(raw, h.b.stats.armor));
  });

  it('passive – every 3rd basic attack deals +50%', () => {
    const h = harness(aldric);
    put(h.b, 450);
    h.b.stats = { ...h.b.stats, armor: 0 };
    h.w.enqueueAttack('a', { targetId: 'b' });
    h.run(100);
    const hits = ofType(h.events, 'damage').filter((e) => e.data.sourceId === 'a').map((e) => e.data.amount);
    expect(hits[2]).toBeCloseTo(hits[0]! * 1.5);
    expect(hits[1]).toBeCloseTo(hits[0]!);
  });

  it('2 – hits every enemy on the dash path once, not those beside it', () => {
    const h = harness(aldric);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    const d = h.w.addHero({ id: 'd', team: 'red', heroClass: 'fighter' });
    put(h.b, 520);
    put(c, 640, ROW_Y + 30);
    put(d, 580, ROW_Y + 130);
    h.cast(h.a, 2, R);
    h.run(10);
    const dash = actionsOf(aldric, 2)[0]!;
    if (dash.kind !== 'dash') throw new Error('expected dash');
    const dmg = firstDamage(dash.onHitAlongPath);
    const raw = scalarAt(dmg.amount.base!, 1) + scalarAt(dmg.amount.adRatio!, 1) * h.a.stats.ad;
    expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(raw, h.b.stats.armor));
    expect(damageTo(h.events, 'c')).toBeGreaterThan(0);
    expect(damageTo(h.events, 'd')).toBe(0);
    expect(h.a.x).toBeCloseTo(700, 0); // enemies do not stop the dash
  });

  it('2 – dashes 300 px toward the cursor, then gets a shield', () => {
    const h = harness(aldric);
    put(h.b, 700, ROW_Y + 200);
    h.cast(h.a, 2, R);
    h.run(8);
    expect(h.a.x).toBeCloseTo(700, 0);
    expect(h.a.shields).toHaveLength(1);
    expect(h.a.shields[0]!.amount).toBeCloseTo(60 + 0.05 * h.a.stats.maxHp);
  });

  it('3 – needs level 4; leaps onto the target (untargetable) and adds 25% missing HP', () => {
    const h = harness(aldric);
    h.a.skillRanks = [1, 1, 0];
    h.w.enqueueLevelSkill('a', { slot: 3 });
    h.run(1);
    expect(h.a.skillRanks[2]).toBe(0);
    h.w.devSetLevel('a', { level: 4 });
    h.w.enqueueLevelSkill('a', { slot: 3 });
    h.run(1);
    expect(h.a.skillRanks[2]).toBe(1);
    h.b.hp = h.b.stats.maxHp - 200_000;
    h.cast(h.a, 3, { x: 700, y: ROW_Y }, 'b');
    expect(h.a.motion?.kind).toBe('leap');
    h.run(10);
    const raw = 115 + 1.45 * h.a.stats.ad + 0.25 * 200_000;
    expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(raw, h.b.stats.armor), 0);
  });
});

describe('Pyra', () => {
  it('1 – fireball explodes on the first enemy, burns (passive dot 2% max HP/s, 3 s)', () => {
    const h = harness(pyra);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 720, ROW_Y + 100); // inside the 120 px explosion, off the path
    c.stats = { ...c.stats, maxHp: 1000 };
    c.hp = 1000;
    h.cast(h.a, 1, R);
    h.run(10);
    const magic = mitigate(70, h.b.stats.mr);
    expect(damageTo(h.events, 'c')).toBeCloseTo(magic);
    expect(c.dots).toHaveLength(1);
    h.run(70);
    expect(damageTo(h.events, 'c')).toBeCloseTo(magic + 3 * mitigate(0.02 * 1000, c.stats.mr));
  });

  it('2 – fire wall across the aim at the point: ticks, slows 25% while inside, burn refreshes (no stacking)', () => {
    const h = harness(pyra);
    put(h.b, 700, ROW_Y + 150); // 150 px along the wall from its center
    h.cast(h.a, 2, { x: 700, y: ROW_Y });
    const z = [...h.w.zones.values()][0]!;
    expect(z.x).toBe(700);
    h.run(2);
    expect(h.b.stats.moveSpeed).toBeCloseTo(340 * 0.75);
    h.run(40);
    expect(h.b.dots.filter((d) => d.key === 'pyra_burn')).toHaveLength(1);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    h.run(60);
    expect(h.w.zones.size).toBe(0);
    expect(h.b.stats.moveSpeed).toBe(340);
  });

  it('3 – meteor: telegraph at the locked point, lands 1 s later even if Pyra walks away', () => {
    const h = harness(pyra);
    const fx = ofType(h.cast(h.a, 3, { x: 700, y: ROW_Y }), 'castFx')[0]!;
    expect(fx.data).toMatchObject({ kind: 'delay', radius: 250, durationMs: 1000, to: { x: 700, y: ROW_Y } });
    h.a.x = 200;
    h.run(18);
    expect(damageTo(h.events, 'b')).toBe(0);
    h.run(2);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(mitigate(300, h.b.stats.mr) - 1);
  });

  it('mage trait – a skill hit on a hero shortens the other cooldowns', () => {
    const h = harness(pyra);
    h.cast(h.a, 2, { x: 700, y: ROW_Y });
    const end2 = h.a.cooldownEnds[1];
    h.cast(h.a, 3, { x: 700, y: ROW_Y });
    h.run(22);
    expect(h.a.cooldownEnds[1]).toBeLessThan(end2);
  });
});

describe('Elara', () => {
  it('1 – arrow rain at the point after its cast time: damage + slow 30%', () => {
    const h = harness(elara);
    h.cast(h.a, 1, { x: 700, y: ROW_Y });
    h.run(5);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    h.run(1);
    expect(h.b.stats.moveSpeed).toBeCloseTo(340 * 0.7);
  });

  it('2 – leaps back 350 px away from the cursor, then +25% move speed', () => {
    const h = harness(elara);
    put(h.a, 600);
    h.cast(h.a, 2, R);
    h.run(8);
    expect(h.a.x).toBeCloseTo(250, 0);
    expect(h.a.stats.moveSpeed).toBeCloseTo(335 * 1.25);
  });

  it('3 – sacred arrow flies far, roots the first hero 1.5 s (tank: −15%)', () => {
    const h = harness(elara, { ...aldric, id: 'tank_fixture', heroClass: 'tank' });
    put(h.b, 1100);
    h.cast(h.a, 3, R);
    h.run(12);
    const root = h.b.statuses.find((s) => s.type === 'root');
    expect(root).toBeDefined();
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    h.run(26); // 1.3 s
    expect(h.b.statuses.some((s) => s.type === 'root')).toBe(false); // 1500 × 0.85 = 1275 ms
  });

  it('passive – +15% move speed on jungle tiles', () => {
    const h = harness(elara);
    h.run(1);
    expect(h.a.stats.moveSpeed).toBe(335);
    put(h.a, tileCenter(25, 14).x);
    h.run(1);
    expect(h.a.stats.moveSpeed).toBeCloseTo(335 * 1.15);
  });
});
