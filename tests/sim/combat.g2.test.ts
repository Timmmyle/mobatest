// G2 – basic-attack rules checked against GAME_DESIGN on the real RIFT_MAP / fixture map, fixed RNG seeds.
import { describe, expect, it } from 'vitest';
import {
  CLASS_BASE_STATS,
  RIFT_MAP,
  TICK_MS,
  heroStatsAtLevel,
  respawnTimeMs,
  type HeroClass,
} from '@rift/shared';
import { World } from '../../server/src/sim/World';
import { TEST_MAP } from '../../server/src/sim/fixtures/testMap';
import { attackPeriodMs, attackWindupMs, edgeDistance } from '../../server/src/sim/systems/combat';
import { Rng } from '../../server/src/sim/rng';
import type { SimEvent, SimHero } from '../../server/src/sim/types';

const Y = 14 * 48 + 24; // open row on TEST_MAP
const CLASSES: HeroClass[] = ['tank', 'fighter', 'assassin', 'mage', 'marksman'];

function pair(a: HeroClass, b: HeroClass, seed = 1, map = TEST_MAP) {
  const w = new World({ map, seed });
  return { w, a: w.addHero({ id: 'a', team: 'blue', heroClass: a }), b: w.addHero({ id: 'b', team: 'red', heroClass: b }) };
}
const put = (h: SimHero, x: number, y = Y) => {
  h.x = x;
  h.y = y;
};
const tough = (h: SimHero) => {
  h.stats = { ...h.stats, maxHp: 1e7 };
  h.hp = 1e7;
};
function run(w: World, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    w.step();
    out.push(...w.drainEvents());
  }
  return out;
}
const damageBy = (ev: SimEvent[], id: string) =>
  ev.filter((e): e is Extract<SimEvent, { type: 'damage' }> => e.type === 'damage' && e.data.sourceId === id);

describe('G2 damage formula', () => {
  // GD §4: physical = dmg × 100 / (100 + armor), checked at several armor levels (level-ups raise armor)
  for (const level of [1, 3, 6, 10]) {
    it(`fighter hits a tank at level ${level}: AD × 100 / (100 + armor)`, () => {
      const { w, a, b } = pair('fighter', 'tank');
      b.level = level;
      b.stats = heroStatsAtLevel('tank', level);
      b.hp = b.stats.maxHp;
      put(a, 800);
      put(b, 900);
      w.enqueueAttack('a', { targetId: 'b' });
      const hit = damageBy(run(w, 12), 'a')[0]!;
      const armor = 35 + 4 * (level - 1); // GD §4 tank armor 35 / +4
      expect(b.stats.armor).toBeCloseTo(armor, 9);
      expect(hit.data.amount).toBeCloseTo((62 * 100) / (100 + armor), 9);
    });
  }

  it('zero armor takes full damage; very high armor still takes some damage (never negative)', () => {
    const { w, a, b } = pair('fighter', 'mage');
    put(a, 800);
    put(b, 900);
    b.stats = { ...b.stats, armor: 0 };
    w.enqueueAttack('a', { targetId: 'b' });
    expect(damageBy(run(w, 12), 'a')[0]!.data.amount).toBeCloseTo(62, 9);
    b.stats = { ...b.stats, armor: 400 };
    const hit = damageBy(run(w, 40), 'a')[0]!;
    expect(hit.data.amount).toBeCloseTo((62 * 100) / 500, 9);
    expect(hit.data.amount).toBeGreaterThan(0);
  });
});

describe('G2 attack speed and range per class', () => {
  for (const cls of CLASSES) {
    it(`${cls}: attacks/second = ${CLASS_BASE_STATS[cls].base.attackSpeed} (GD §4), period = 1000/aps`, () => {
      // GD §4 class table
      const { w, a, b } = pair(cls, 'tank');
      expect(a.stats.attackSpeed).toBe(CLASS_BASE_STATS[cls].base.attackSpeed);
      expect(attackPeriodMs(a)).toBeCloseTo(1000 / a.stats.attackSpeed, 9);
      tough(b);
      put(a, 800);
      put(b, 800 + a.radius + b.radius + Math.min(100, a.stats.attackRange - 10));
      w.enqueueAttack('a', { targetId: 'b' });
      const hits = damageBy(run(w, 600), 'a').length; // 30 s
      expect(Math.abs(hits - 30 * a.stats.attackSpeed)).toBeLessThanOrEqual(1);
      expect(attackWindupMs(a)).toBeLessThanOrEqual(attackPeriodMs(a) * 0.6);
    });
  }

  const RANGE: Record<HeroClass, number> = { tank: 125, fighter: 135, assassin: 125, mage: 500, marksman: 550 };
  for (const cls of CLASSES) {
    it(`${cls}: attack range ${RANGE[cls]} px (GD §4), edge to edge`, () => {
      expect(CLASS_BASE_STATS[cls].base.attackRange).toBe(RANGE[cls]);
      // in range (gap 1 px inside): hits without moving
      let s = pair(cls, 'tank');
      tough(s.b);
      put(s.a, 800);
      put(s.b, 800 + s.a.radius + s.b.radius + RANGE[cls] - 1);
      s.w.enqueueAttack('a', { targetId: 'b' });
      let ev = run(s.w, 40);
      expect(s.a.x).toBe(800);
      expect(damageBy(ev, 'a').length).toBeGreaterThan(0);
      // 5 px outside range with WASD blocking the auto-approach: no hit
      s = pair(cls, 'tank');
      tough(s.b);
      put(s.a, 800);
      put(s.b, 800 + s.a.radius + s.b.radius + RANGE[cls] + 5);
      s.w.enqueueAttack('a', { targetId: 'b' });
      for (let i = 0; i < 40; i++) {
        const h = s.a;
        s.w.enqueueInput('a', { seq: h.lastQueuedSeq + 1, move: { x: 0, y: i % 2 ? 1 : -1 }, aim: { x: 0, y: 0 } });
        s.w.step();
      }
      ev = s.w.drainEvents();
      expect(damageBy(ev, 'a')).toHaveLength(0);
    });
  }
});

describe('G2 respawn time', () => {
  // GD §4: respawn = 6s + 1.5s × level
  for (const level of [1, 4, 7, 10]) {
    it(`level ${level} hero respawns exactly ${6 + 2 * level}s after death`, () => {
      const { w, a, b } = pair('fighter', 'fighter');
      b.level = level;
      put(a, 800);
      put(b, 900);
      b.hp = 1;
      w.enqueueAttack('a', { targetId: 'b' });
      let deathAt = -1;
      for (let i = 0; i < 60 && deathAt < 0; i++) {
        const t = w.timeMs;
        w.step();
        if (w.drainEvents().some((e) => e.type === 'death')) deathAt = t;
      }
      expect(deathAt).toBeGreaterThanOrEqual(0);
      expect(b.dead).toBe(true);
      expect(b.respawnAt - deathAt).toBe((6 + 1.5 * level) * 1000);
      expect(respawnTimeMs(level)).toBe((6 + 1.5 * level) * 1000);
      let respawnTick = -1;
      for (let i = 0; i < 20 * 40 && respawnTick < 0; i++) {
        w.step();
        if (w.drainEvents().some((e) => e.type === 'respawn')) respawnTick = w.timeMs - TICK_MS;
      }
      expect(respawnTick - deathAt).toBe((6 + 1.5 * level) * 1000);
      expect(b.dead).toBe(false);
    });
  }
});

describe('G2 invalid targets', () => {
  it('cannot attack an ally by id or by point (GD §3: only enemies)', () => {
    const w = new World({ map: TEST_MAP, seed: 1 });
    const a = w.addHero({ id: 'a', team: 'blue' });
    const ally = w.addHero({ id: 'ally', team: 'blue' });
    put(a, 800);
    put(ally, 850);
    w.enqueueAttack('a', { targetId: 'ally' });
    w.enqueueAttack('a', { point: { x: ally.x, y: ally.y } });
    const ev = run(w, 40);
    expect(a.attackTargetId).toBe('');
    expect(ally.hp).toBe(ally.stats.maxHp);
    expect(damageBy(ev, 'a')).toHaveLength(0);
  });

  it('cannot attack itself', () => {
    const { w, a } = pair('fighter', 'fighter');
    w.enqueueAttack('a', { targetId: 'a' });
    run(w, 40);
    expect(a.attackTargetId).toBe('');
    expect(a.hp).toBe(a.stats.maxHp);
  });

  it('a dead hero cannot be targeted, and cannot attack while dead', () => {
    const { w, a, b } = pair('fighter', 'fighter');
    put(a, 800);
    put(b, 900);
    b.hp = 1;
    w.enqueueAttack('a', { targetId: 'b' });
    run(w, 30);
    expect(b.dead).toBe(true);
    const aHp = a.hp;
    w.enqueueAttack('a', { targetId: 'b' });
    w.enqueueAttack('b', { targetId: 'a' });
    const ev = run(w, 40);
    expect(damageBy(ev, 'a')).toHaveLength(0);
    expect(damageBy(ev, 'b')).toHaveLength(0);
    expect(a.attackTargetId).toBe('');
    expect(b.attackTargetId).toBe('');
    expect(a.hp).toBeGreaterThanOrEqual(aHp); // no damage taken
    expect(b.hp).toBe(0);
  });

  it('unknown target id does nothing', () => {
    const { w, a } = pair('fighter', 'fighter');
    w.enqueueAttack('a', { targetId: 'nobody' });
    run(w, 10);
    expect(a.attackTargetId).toBe('');
  });
});

describe('G2 1v1 bot duel on RIFT_MAP is reproducible', () => {
  function duel(seed: number, ca: HeroClass, cb: HeroClass) {
    const w = new World({ map: RIFT_MAP, seed });
    const a = w.addHero({ id: 'a', team: 'blue', heroClass: ca });
    const b = w.addHero({ id: 'b', team: 'red', heroClass: cb });
    a.x = 40 * 48;
    a.y = 53 * 48;
    b.x = 46 * 48;
    b.y = 53 * 48;
    const rng = new Rng(seed ^ 0x51ed270b);
    const log: string[] = [];
    let deaths = 0;
    for (let t = 0; t < 20 * 90 && deaths < 1; t++) {
      for (const h of [a, b]) {
        if (h.dead) continue;
        const foe = h === a ? b : a;
        const r = rng.next();
        if (r < 0.15) w.enqueueInput(h.id, { seq: h.lastQueuedSeq + 1, move: { x: rng.range(-1, 1), y: rng.range(-1, 1) }, aim: { x: foe.x, y: foe.y } });
        else if (!foe.dead) w.enqueueAttack(h.id, { targetId: foe.id });
      }
      w.step();
      for (const e of w.drainEvents()) {
        if (e.type === 'death') deaths++;
        log.push(`${w.tick}:${e.type}:${JSON.stringify(e.data)}`);
      }
      for (const h of [a, b]) {
        expect(h.hp).toBeGreaterThanOrEqual(0);
        expect(h.hp).toBeLessThanOrEqual(h.stats.maxHp + 1e-9);
      }
    }
    return { log, deaths, end: [a.x, a.y, a.hp, b.x, b.y, b.hp, a.kills, b.kills] };
  }

  for (const [ca, cb] of [['fighter', 'marksman'], ['mage', 'assassin'], ['tank', 'tank']] as const) {
    it(`${ca} vs ${cb}: same seed → identical event log and end state, someone dies`, () => {
      const r1 = duel(99, ca, cb);
      const r2 = duel(99, ca, cb);
      expect(r1.deaths).toBeGreaterThanOrEqual(1);
      expect(r2).toEqual(r1);
    });
  }
});
