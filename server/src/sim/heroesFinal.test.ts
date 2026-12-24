/*
 * Scenario tests for the last five heroes (Atlas-7, Kharzul, Ion, Mor'Ghul, Lumen) with the real registry
 * (shared/src/heroes). Each test checks the key thing the kit promises in GAME_DESIGN §6.
 */
import { describe, expect, it } from 'vitest';
import { HEROES, type HeroDef } from '@rift/shared';
import { ROW_Y, SKILL_MAP, damageTo, harness, heroDef, ofType, put, skill, type Harness } from './fixtures/skillKit';
import { tileCenter } from './fixtures/testMap';
import { applyStatus } from './skills/effects';
import { spawnMinion } from './systems/minions';
import type { SimHero } from './types';
import { hasStatus } from './units';

const atlas7 = HEROES['atlas7']!;
const kharzul = HEROES['kharzul']!;
const ion = HEROES['ion']!;
const morghul = HEROES['morghul']!;
const lumen = HEROES['lumen']!;
const rex = HEROES['rex']!;

const FAR = { x: 1300, y: ROW_Y };

/** Enemy fixture with a ranged one-shot projectile (damage to whoever it hits) in slot 1. */
const SHOOTER: HeroDef = heroDef('shooter', {
  skills: {
    1: skill(1, [{ kind: 'projectile', speed: 1500, range: 900, radius: 20, filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'true', amount: { base: 100 } }] }], { cooldownMs: 0 }),
  },
});

/** Enemy fixture that deals 5000 true damage in a cone toward the aim (kills anything fragile). */
const KILLER: HeroDef = heroDef('killer', {
  skills: {
    1: skill(1, [{ kind: 'cone', radius: 600, angleDeg: 90, filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'true', amount: { base: 5000 } }] }], { cooldownMs: 0 }),
  },
});

function give(h: Harness, u: SimHero, type: Parameters<typeof hasStatus>[1], ms: number): void {
  applyStatus(h.w, u, type, ms, { sourceId: 'x', sourceTeam: u.team === 'blue' ? 'red' : 'blue', power: 0 });
}

function until(h: Harness, pred: () => boolean, n = 400): number {
  for (let i = 0; i < n; i++) {
    if (pred()) return i;
    h.run(1);
  }
  return pred() ? n : -1;
}

function mySummons(h: Harness, owner: string) {
  return [...h.w.summons.values()].filter((s) => s.ownerId === owner);
}

describe('Atlas-7', () => {
  it('is a sturdy tank (hard)', () => {
    expect(atlas7.difficulty).toBe('hard');
    expect(atlas7.statOverrides?.maxHp).toBeGreaterThan(0);
  });

  it('passive – the 4th basic hit stuns for 0.5 s (not before)', () => {
    const h = harness(atlas7);
    put(h.b, 480);
    h.w.enqueueAttack('a', { targetId: 'b' });
    let hits = 0;
    let stunAtHit = -1;
    for (let i = 0; i < 400 && stunAtHit < 0; i++) {
      const ev = h.run(1);
      hits += ofType(ev, 'damage').filter((e) => e.data.sourceId === 'a' && e.data.targetId === 'b').length;
      if (hasStatus(h.b, 'stun')) stunAtHit = hits;
    }
    expect(stunAtHit).toBe(4);
  });

  it('1 – hook pulls the first enemy hit toward Atlas and damages it', () => {
    const h = harness(atlas7);
    const startX = h.b.x;
    h.cast(h.a, 1, { x: 700, y: ROW_Y });
    h.run(30);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    expect(h.b.x).toBeLessThan(startX - 100);
    expect(Math.abs(h.b.y - ROW_Y)).toBeLessThan(5);
  });

  it('2 – the front shield destroys enemy projectiles for 3 s and follows Atlas', () => {
    const control = harness(atlas7, SHOOTER);
    put(control.b, 900);
    control.b.skillRanks = [1, 0, 0];
    control.cast(control.b, 1, { x: 400, y: ROW_Y });
    control.run(30);
    expect(damageTo(control.events, 'a')).toBeGreaterThan(0);

    const h = harness(atlas7, SHOOTER);
    put(h.b, 900);
    h.b.skillRanks = [1, 0, 0];
    h.cast(h.a, 2, { x: 900, y: ROW_Y });
    expect(h.w.zones.size).toBe(1);
    h.run(2);
    h.cast(h.b, 1, { x: 400, y: ROW_Y });
    h.run(30);
    expect(damageTo(h.events, 'a')).toBe(0);
    // the shield also blocks after Atlas walked a bit (followCaster)
    put(h.a, 450);
    h.run(2);
    h.b.cooldownEnds[0] = 0;
    h.cast(h.b, 1, { x: 450, y: ROW_Y });
    h.run(30);
    expect(damageTo(h.events, 'a')).toBe(0);
    // expires after 3 s
    h.run(70);
    expect(h.w.zones.size).toBe(0);
    h.b.cooldownEnds[0] = 0;
    h.cast(h.b, 1, { x: 450, y: ROW_Y });
    h.run(30);
    expect(damageTo(h.events, 'a')).toBeGreaterThan(0);
  });

  it('3 – charge 700 px knocks up every enemy on the path for 1 s', () => {
    const h = harness(atlas7);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 900);
    h.b.stats = { ...h.b.stats, maxHp: 1e6 };
    h.cast(h.a, 3, { x: 1100, y: ROW_Y });
    h.run(12);
    expect(hasStatus(h.b, 'airborne')).toBe(true);
    expect(hasStatus(c, 'airborne')).toBe(true);
    expect(h.a.x).toBeGreaterThan(1050);
    h.run(25);
    expect(hasStatus(h.b, 'airborne')).toBe(false);
  });
});

describe('Kharzul', () => {
  it('passive – attack speed rises as HP drops (up to +60%)', () => {
    const h = harness(kharzul);
    h.run(1);
    const full = h.a.stats.attackSpeed;
    h.a.hp = h.a.stats.maxHp * 0.5;
    h.run(1);
    expect(h.a.stats.attackSpeed).toBeCloseTo(full * 1.3, 5);
    h.a.hp = 1;
    h.run(1);
    expect(h.a.stats.attackSpeed).toBeGreaterThan(full * 1.59);
  });

  it('1 – cone damages and heals 40% of the damage dealt', () => {
    const h = harness(kharzul);
    put(h.b, 550);
    h.a.hp = 5e5;
    h.cast(h.a, 1, { x: 550, y: ROW_Y });
    h.run(10);
    const dmg = damageTo(h.events, 'b');
    expect(dmg).toBeGreaterThan(0);
    expect(h.a.hp - 5e5).toBeCloseTo(0.4 * dmg, 0);
  });

  it('2 – roar heals per enemy within 350 px', () => {
    const h = harness(kharzul);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(h.b, 700);
    put(c, 600);
    h.a.hp = 5e5;
    h.cast(h.a, 2, { x: 400, y: ROW_Y });
    h.run(1);
    expect(h.a.hp - 5e5).toBeCloseTo(2 * 50, 5);
    // an enemy out of range does not count
    h.a.cooldownEnds[1] = 0;
    put(c, 1000);
    h.a.hp = 5e5;
    h.cast(h.a, 2, { x: 400, y: ROW_Y });
    h.run(1);
    expect(h.a.hp - 5e5).toBeCloseTo(50, 5);
  });

  it('3 – undying: lethal damage leaves 1 HP for 3 s, then he can die', () => {
    const h = harness(kharzul, KILLER, { fragile: true });
    h.b.skillRanks = [1, 0, 0];
    h.a.hp = 40;
    h.cast(h.a, 3, { x: 700, y: ROW_Y });
    h.run(1);
    expect(hasStatus(h.a, 'undying')).toBe(true);
    h.cast(h.b, 1, { x: 400, y: ROW_Y });
    h.run(3);
    expect(h.a.dead).toBe(false);
    expect(h.a.hp).toBeGreaterThanOrEqual(1);
    h.run(65); // past 3 s
    h.a.hp = 40;
    h.b.cooldownEnds[0] = 0;
    h.cast(h.b, 1, { x: 400, y: ROW_Y });
    h.run(3);
    expect(h.a.dead).toBe(true);
  });
});

describe('Ion', () => {
  it('passive – 3 basic hits detonate the charge for bonus magic damage', () => {
    const h = harness(ion);
    put(h.b, 480);
    h.w.enqueueAttack('a', { targetId: 'b' });
    let basics = 0;
    let bonusAt = -1;
    for (let i = 0; i < 500 && bonusAt < 0; i++) {
      for (const e of ofType(h.run(1), 'damage')) {
        if (e.data.sourceId !== 'a' || e.data.targetId !== 'b') continue;
        if (e.data.damageType === 'magic') bonusAt = basics;
        else if (e.data.source === 'basic') basics++;
      }
    }
    expect(bonusAt).toBe(3);
  });

  it('1 – laser pierces every enemy along 600 px', () => {
    const h = harness(ion);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(h.b, 600);
    put(c, 850);
    h.b.stats = { ...h.b.stats, maxHp: 1e6 };
    h.cast(h.a, 1, { x: 900, y: ROW_Y });
    h.run(5);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    expect(damageTo(h.events, 'c')).toBeGreaterThan(0);
  });

  it('2 – hidden trap (max 2): roots the first enemy that steps on it for 1 s and is consumed', () => {
    const h = harness(ion);
    put(h.b, FAR.x);
    h.cast(h.a, 2, { x: 700, y: ROW_Y });
    const z = [...h.w.zones.values()][0]!;
    expect(z.action.hiddenFromEnemies).toBe(true);
    h.run(15); // armed, nobody in it
    expect(hasStatus(h.b, 'root')).toBe(false);
    put(h.b, 700);
    h.run(2);
    expect(hasStatus(h.b, 'root')).toBe(true);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    expect(h.w.zones.size).toBe(0);
    h.run(30);
    expect(hasStatus(h.b, 'root')).toBe(false);

    // at most 2 traps alive
    for (const x of [600, 650, 700]) {
      h.a.cooldownEnds[1] = 0;
      h.cast(h.a, 2, { x, y: ROW_Y });
    }
    expect(h.w.zones.size).toBe(2);
  });

  it('3 – overload: 3 s later bursts for ~30% of the damage dealt meanwhile', () => {
    const h = harness(ion);
    h.cast(h.a, 3, { x: 700, y: ROW_Y }, 'b');
    const t0 = h.w.timeMs;
    h.cast(h.a, 1, { x: 700, y: ROW_Y });
    h.run(10);
    const dealt = damageTo(h.events, 'b');
    expect(dealt).toBeGreaterThan(0);
    expect(damageTo(h.events.filter((e) => e.type === 'damage' && e.data.damageType === 'magic'), 'b')).toBe(0);
    let burst = 0;
    let burstAt = 0;
    for (let i = 0; i < 80 && burst === 0; i++) {
      for (const e of ofType(h.run(1), 'damage')) {
        if (e.data.targetId === 'b' && e.data.damageType === 'magic') {
          burst += e.data.amount;
          burstAt = h.w.timeMs;
        }
      }
    }
    expect(burstAt - t0).toBeGreaterThanOrEqual(2900);
    expect(burstAt - t0).toBeLessThanOrEqual(3200);
    expect(burst).toBeGreaterThan(0.15 * dealt);
    expect(burst).toBeLessThan(0.35 * dealt);
  });
});

describe("Mor'Ghul", () => {
  it('declares the morghul_skeleton summon', () => {
    expect(morghul.summons?.map((s) => s.id)).toEqual(['morghul_skeleton']);
  });

  it('passive – a nearby enemy minion dying heals 2% max HP', () => {
    const h = harness(morghul, KILLER);
    put(h.b, 1300);
    const m = spawnMinion(h.w, 'red', SKILL_MAP.lanes[0]!, 'melee', { x: 500, y: ROW_Y + 100 });
    m.hp = 1;
    h.a.hp = 5e5;
    const before = h.a.hp;
    h.cast(h.a, 1, { x: m.x, y: m.y }, m.id);
    h.run(8);
    expect(h.w.npcs.has(m.id) && !m.dead).toBe(false);
    // 2% of 1e6 from the passive (the drain heal itself is at most a few HP: the minion had 1 HP)
    expect(h.a.hp - before).toBeGreaterThanOrEqual(0.02 * h.a.stats.maxHp);
  });

  it('1 – drain damages and heals 50% of the damage dealt', () => {
    const h = harness(morghul);
    h.a.hp = 5e5;
    h.cast(h.a, 1, { x: 700, y: ROW_Y }, 'b');
    h.run(8);
    const dmg = damageTo(h.events, 'b');
    expect(dmg).toBeGreaterThan(0);
    expect(h.a.hp - 5e5).toBeCloseTo(0.5 * dmg, 0);
  });

  it('2 – summons 2 skeletons for 10 s that fight for him', () => {
    const h = harness(morghul);
    h.cast(h.a, 2, { x: 400, y: ROW_Y });
    h.run(1);
    expect(mySummons(h, 'a')).toHaveLength(2);
    h.run(60);
    expect(damageTo(h.events.filter((e) => e.type === 'damage' && e.data.source === 'basic' && e.data.sourceId !== 'a'), 'b')).toBeGreaterThan(0);
    h.run(160);
    expect(mySummons(h, 'a')).toHaveLength(0);
  });

  it('3 – curse ticks magic damage for 5 s; an enemy dying inside becomes a skeleton on our side', () => {
    const h = harness(morghul, undefined, { fragile: true });
    h.a.skillRanks = [1, 1, 1];
    h.b.hp = 20;
    put(h.b, 700);
    h.cast(h.a, 3, { x: 700, y: ROW_Y });
    h.run(14);
    expect(h.b.dead).toBe(true);
    const sk = mySummons(h, 'a');
    expect(sk).toHaveLength(1);
    expect(Math.abs(sk[0]!.x - 700)).toBeLessThan(120);
    expect(sk[0]!.team).toBe('blue');

    // a healthy target takes damage over time
    const t = harness(morghul);
    t.cast(t.a, 3, { x: 700, y: ROW_Y });
    t.run(30);
    const early = damageTo(t.events, 'b');
    expect(early).toBeGreaterThan(0);
    t.run(100);
    expect(damageTo(t.events, 'b')).toBeGreaterThan(early);
    expect(t.w.zones.size).toBe(0);
  });
});

describe('Lumen', () => {
  it('passive – basic hits heal the nearest ally (not himself)', () => {
    const h = harness(lumen);
    const ally = h.w.addHero({ id: 'ally', team: 'blue', heroClass: 'tank' });
    put(ally, 300);
    ally.baseStats = { ...ally.baseStats, maxHp: 1000, hpRegen: 0 };
    h.run(1);
    ally.hp = 500;
    h.a.hp = 5e5;
    h.w.enqueueAttack('a', { targetId: 'b' });
    const heals = () => ofType(h.events, 'heal').filter((e) => e.data.targetId === 'ally');
    expect(until(h, () => heals().length > 0, 200)).toBeGreaterThan(0);
    expect(heals()[0]!.data.amount).toBeCloseTo(0.02 * ally.stats.maxHp, 5);
    expect(ofType(h.events, 'heal').some((e) => e.data.targetId === 'a')).toBe(false);
    expect(h.a.hp).toBeLessThanOrEqual(5e5);
  });

  it('1 – beam pierces every enemy along 900 px', () => {
    const h = harness(lumen);
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 1100);
    c.stats = { ...c.stats, maxHp: 1e6 };
    h.cast(h.a, 1, { x: 1000, y: ROW_Y });
    h.run(5);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(0);
    expect(damageTo(h.events, 'c')).toBeGreaterThan(0);
  });

  it('2 – seal gives +30% attack speed to himself and allies within 500 px only', () => {
    const h = harness(lumen);
    const near = h.w.addHero({ id: 'near', team: 'blue', heroClass: 'marksman' });
    const far = h.w.addHero({ id: 'far', team: 'blue', heroClass: 'marksman' });
    put(near, 700, ROW_Y - 100);
    put(far, 1100);
    h.run(1);
    const [a0, n0, f0, b0] = [h.a, near, far, h.b].map((u) => u.stats.attackSpeed);
    h.cast(h.a, 2, { x: 400, y: ROW_Y });
    h.run(1);
    expect(h.a.stats.attackSpeed).toBeCloseTo(a0! * 1.3, 5);
    expect(near.stats.attackSpeed).toBeCloseTo(n0! * 1.3, 5);
    expect(far.stats.attackSpeed).toBeCloseTo(f0!, 5);
    expect(h.b.stats.attackSpeed).toBeCloseTo(b0!, 5);
    h.run(90); // 4 s later
    expect(h.a.stats.attackSpeed).toBeCloseTo(a0!, 5);
  });

  it('3 – verdict: 1.5 s charge, then a 4000 px beam that hits far enemies; CC interrupts it', () => {
    const def = lumen.skills[2].actions[0];
    expect(def.kind).toBe('channel');
    const h = harness(lumen);
    put(h.b, FAR.x);
    h.w.enqueueInput('a', { seq: 1, move: { x: 0, y: 0 }, aim: { x: FAR.x, y: ROW_Y } });
    h.cast(h.a, 3, { x: 1000, y: ROW_Y });
    h.run(20); // 1 s: still charging
    expect(damageTo(h.events, 'b')).toBe(0);
    expect(h.a.x).toBe(400);
    h.run(15);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(200);

    const i = harness(lumen);
    put(i.b, FAR.x);
    i.w.enqueueInput('a', { seq: 1, move: { x: 0, y: 0 }, aim: { x: FAR.x, y: ROW_Y } });
    i.cast(i.a, 3, { x: 1000, y: ROW_Y });
    i.run(8);
    give(i, i.a, 'stun', 300);
    i.run(40);
    expect(damageTo(i.events, 'b')).toBe(0);
  });
});

describe('Rex 3 – supersonic bullet', () => {
  it('one shot after a 1 s aim: pierces, crosses walls and ends at the map edge; CC interrupts it', () => {
    // wall col 22 rows 2–9 stands between them on row 5
    const y = tileCenter(0, 5).y;
    const setup = () => {
      const h = harness(rex);
      put(h.a, tileCenter(18, 5).x, y);
      put(h.b, tileCenter(25, 5).x, y);
      h.w.enqueueInput('a', { seq: 1, move: { x: 0, y: 0 }, aim: { x: 2000, y } });
      h.cast(h.a, 3, { x: 2000, y });
      return h;
    };
    const h = setup();
    h.run(16);
    expect(h.w.skillShots.size).toBe(0);
    expect(damageTo(h.events, 'b')).toBe(0);
    let shots = 0;
    let far = 0;
    for (let i = 0; i < 60; i++) {
      h.run(1);
      shots = Math.max(shots, h.w.skillShots.size);
      for (const s of h.w.skillShots.values()) far = Math.max(far, s.x);
    }
    expect(shots).toBe(1);
    expect(h.events.filter((e) => e.type === 'damage' && e.data.targetId === 'b')).toHaveLength(1);
    expect(damageTo(h.events, 'b')).toBeGreaterThan(190);
    const edge = h.w.grid.cols * h.w.grid.tileSize;
    expect(far).toBeGreaterThan(edge - 200);
    expect(far).toBeLessThan(edge + 20);
    expect(h.w.skillShots.size).toBe(0);

    const i = setup();
    i.run(8);
    give(i, i.a, 'stun', 300);
    i.run(60);
    expect(damageTo(i.events, 'b')).toBe(0);
  });
});

describe('Lumen – basic attack range', () => {
  it('is 480, shorter than the 550 of the other marksmen', () => {
    const h = harness(lumen);
    expect(h.a.stats.attackRange).toBe(480);
    expect(harness(rex).a.stats.attackRange).toBe(550);
  });
});
