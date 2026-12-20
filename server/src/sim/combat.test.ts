/*
 * Integration tests for T2.1: basic attacks, projectiles, damage, death/respawn, fountain,
 * soft hero separation. Everything goes through World.step() like the room does.
 */
import { describe, expect, it } from 'vitest';
import {
  CLASS_BASE_STATS,
  FOUNTAIN_HEAL_PCT_PER_SEC,
  RIFT_MAP,
  TICK_MS,
  circleHitsWall,
  mitigate,
  respawnTimeMs,
  type HeroClass,
  type InputMsg,
} from '@rift/shared';
import { TEST_MAP } from './fixtures/testMap';
import { Rng } from './rng';
import { attackPeriodMs, attackWindupMs, edgeDistance } from './systems/combat';
import { ATTACK_LEASH, BASIC_PROJECTILE_SPEED, SEPARATION_MAX_PUSH } from './tuning';
import type { SimEvent, SimHero } from './types';
import { World } from './World';

/** Open floor row on TEST_MAP, away from both fountains. */
const Y = 14 * 48 + 24;

function setup(classA: HeroClass = 'fighter', classB: HeroClass = 'fighter', seed = 1) {
  const w = new World({ map: TEST_MAP, seed });
  const a = w.addHero({ id: 'a', team: 'blue', heroClass: classA });
  const b = w.addHero({ id: 'b', team: 'red', heroClass: classB });
  noRegen(a);
  noRegen(b);
  return { w, a, b };
}

/** Exact HP checks: switch off Stats.hpRegen (covered by its own test in regen.test.ts). */
function noRegen(h: SimHero): void {
  h.stats = { ...h.stats, hpRegen: 0 };
}

function put(h: SimHero, x: number, y = Y): void {
  h.x = x;
  h.y = y;
}

/** Allied (blue) hero standing near `target` so blue sees it (attacks need vision). */
function spotter(w: World, target: SimHero): SimHero {
  const s = w.addHero({ id: 'spot', team: 'blue' });
  put(s, target.x - 300, target.y);
  return s;
}

/** Makes a hero a punching bag that never dies. */
function tough(h: SimHero): void {
  h.stats = { ...h.stats, maxHp: 1e7 };
  h.hp = 1e7;
}

/** Queues one WASD input for hero `id` (next seq). */
function move(w: World, id: string, x: number, y: number): void {
  const h = w.heroes.get(id)!;
  const msg: InputMsg = { seq: h.lastQueuedSeq + 1, move: { x, y }, aim: { x: h.x, y: h.y } };
  w.enqueueInput(id, msg);
}

/** Steps n ticks, collecting events. */
function run(w: World, n: number, each?: (tick: number) => void): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    each?.(i);
    w.step();
    out.push(...w.drainEvents());
  }
  return out;
}

const hitsBy = (events: SimEvent[], sourceId: string) =>
  events.filter((e): e is Extract<SimEvent, { type: 'damage' }> => e.type === 'damage' && e.data.sourceId === sourceId);

describe('basic attack – targeting and range', () => {
  it('derives dev heroes from the class (defId dev-<class>, ranged when range ≥ 300)', () => {
    const { a, b } = setup('fighter', 'marksman');
    expect(a.defId).toBe('dev-fighter');
    expect(b.defId).toBe('dev-marksman');
    expect(a.attack.ranged).toBe(false);
    expect(b.attack.ranged).toBe(true);
    expect(b.stats.attackRange).toBe(CLASS_BASE_STATS.marksman.base.attackRange);
  });

  it('attacks without moving when already in range (range measured edge to edge)', () => {
    const { w, a, b } = setup();
    tough(b);
    put(a, 800);
    put(b, 800 + a.radius + b.radius + a.stats.attackRange - 1); // edge gap 134 < 135
    w.enqueueAttack('a', { targetId: 'b' });
    const ev = run(w, 20);
    expect(a.x).toBe(800);
    expect(hitsBy(ev, 'a').length).toBeGreaterThan(0);
  });

  it('walks to a target out of range, stops just inside range, then attacks', () => {
    const { w, a, b } = setup();
    tough(b);
    put(a, 600);
    put(b, 1100);
    w.enqueueAttack('a', { targetId: 'b' });
    let firstHitGap = NaN;
    run(w, 80, () => {
      const ev = w.drainEvents();
      if (Number.isNaN(firstHitGap) && hitsBy(ev, 'a').length > 0) firstHitGap = edgeDistance(a, b);
    });
    const gap = edgeDistance(a, b);
    expect(gap).toBeLessThanOrEqual(a.stats.attackRange);
    expect(gap).toBeGreaterThan(a.stats.attackRange - 1);
    expect(b.hp).toBeLessThan(1e7);
    expect(b.x).toBe(1100); // target never moved
  });

  it('does not attack just outside range without the auto-approach (WASD cancelled it)', () => {
    const { w, a, b } = setup();
    tough(b);
    put(a, 800);
    put(b, 800 + a.radius + b.radius + a.stats.attackRange + 5);
    w.enqueueAttack('a', { targetId: 'b' });
    move(w, 'a', 0, -1); // WASD in the same tick: cancels approach, keeps the lock
    move(w, 'a', 0, 1);
    const ev = run(w, 40);
    expect(a.chasing).toBe(false);
    expect(hitsBy(ev, 'a')).toHaveLength(0);
    // M3 fix (GD §3): the button was released and the target is out of range → lock dropped.
    expect(a.attackTargetId).toBe('');
    // target later walks into range → NO attack without a new click
    put(b, a.x + a.radius + b.radius + 100, a.y);
    const ev2 = run(w, 30);
    expect(hitsBy(ev2, 'a')).toHaveLength(0);
  });

  describe('attack lock lifetime (M3 fix, GD §3)', () => {
    it('released: target walking out of range ends the fight; walking back does not restart it', () => {
      const { w, a, b } = setup();
      tough(b);
      put(a, 800);
      put(b, 800 + a.radius + b.radius + 50);
      w.enqueueAttack('a', { targetId: 'b' });
      const ev = run(w, 40); // 2s, single click, fight in place
      expect(hitsBy(ev, 'a').length).toBeGreaterThan(0);
      put(b, 800 + a.radius + b.radius + a.stats.attackRange + 400); // victim walks away
      run(w, 2);
      expect(a.attackTargetId).toBe('');
      put(b, 800 + a.radius + b.radius + 50); // and comes back
      expect(hitsBy(run(w, 40), 'a')).toHaveLength(0);
    });

    it('single click on a far target chases at most ATTACK_CHASE_MAX_MS', () => {
      const { w, a, b } = setup();
      tough(b);
      put(a, 300);
      put(b, 300 + 3000); // too far to reach in 3s at ~340px/s
      spotter(w, b); // outside a's vision radius: an ally keeps b visible (fog rule)
      w.enqueueAttack('a', { targetId: 'b' });
      run(w, 20);
      expect(a.chasing).toBe(true);
      run(w, 60 + 2); // > 3s since the click
      expect(a.attackTargetId).toBe('');
      expect(a.chasing).toBe(false);
    });

    it('held button (command every 200ms) keeps chasing a fleeing target', () => {
      const { w, a, b } = setup();
      tough(b);
      put(a, 300);
      put(b, 300 + 3000);
      spotter(w, b);
      for (let i = 0; i < 25; i++) {
        // 5s of holding
        w.enqueueAttack('a', { targetId: 'b' });
        run(w, 4);
      }
      expect(a.attackTargetId).toBe('b');
      expect(a.chasing).toBe(true);
    });
  });

  it('attack {point} picks the enemy nearest the point within 120px, ignores allies and empty ground', () => {
    const w = new World({ map: TEST_MAP, seed: 1 });
    const a = w.addHero({ id: 'a', team: 'blue' });
    const ally = w.addHero({ id: 'ally', team: 'blue' });
    const e1 = w.addHero({ id: 'e1', team: 'red' });
    const e2 = w.addHero({ id: 'e2', team: 'red' });
    put(a, 300);
    put(ally, 900);
    put(e1, 1000);
    put(e2, 1200);
    w.enqueueAttack('a', { point: { x: 900, y: Y } }); // ally under the cursor, e1 edge at 78px
    w.step();
    expect(a.attackTargetId).toBe('e1');
    w.enqueueStopAttack('a');
    w.step();
    expect(a.attackTargetId).toBe('');
    w.enqueueAttack('a', { point: { x: 600, y: Y } }); // nothing within 120px
    w.step();
    expect(a.attackTargetId).toBe('');
    w.enqueueAttack('a', { targetId: 'ally' }); // invalid target id, no point
    w.enqueueAttack('a', { targetId: 'nope', point: { x: 1190, y: Y + 30 } }); // falls back to the point
    w.step();
    expect(a.attackTargetId).toBe('e2');
  });

  it('rejects malformed attack payloads', () => {
    const { w } = setup();
    expect(w.enqueueAttack('a', null)).toBe('invalid');
    expect(w.enqueueAttack('a', {})).toBe('invalid');
    expect(w.enqueueAttack('a', { point: { x: NaN, y: 0 } })).toBe('invalid');
    expect(w.enqueueAttack('a', { targetId: 5 })).toBe('invalid');
    expect(w.enqueueAttack('zzz', { targetId: 'a' })).toBe('unknownHero');
  });
});

describe('basic attack – timing', () => {
  for (const cls of ['fighter', 'tank', 'marksman'] as const) {
    it(`${cls}: exactly attackSpeed attacks per second over 20 s`, () => {
      const { w, a, b } = setup(cls, 'tank');
      tough(b);
      put(a, 800);
      put(b, 800 + a.radius + b.radius + Math.min(100, a.stats.attackRange - 10));
      w.enqueueAttack('a', { targetId: 'b' });
      const ev = run(w, 400); // 20 s
      const hits = hitsBy(ev, 'a').length;
      // attacks start at k × period (fractional start kept), each lands windup later
      const expected = Math.floor((20_000 - TICK_MS - attackWindupMs(a)) / attackPeriodMs(a)) + 1;
      expect(hits).toBe(expected);
      expect(Math.abs(hits - 20 * a.stats.attackSpeed)).toBeLessThanOrEqual(1);
    });
  }

  it('marksman trait: +4% attack speed per level', () => {
    const { a } = setup('marksman');
    expect(a.stats.attackSpeed).toBeCloseTo(0.68, 9);
    const w = new World({ map: TEST_MAP });
    const m = w.addHero({ id: 'm', team: 'blue', heroClass: 'marksman' });
    expect(attackPeriodMs(m)).toBeCloseTo(1000 / 0.68, 6);
  });

  it('windup is ~30% of the attack period and damage lands only after it', () => {
    const { w, a, b } = setup();
    tough(b);
    put(a, 800);
    put(b, 900);
    expect(attackWindupMs(a)).toBeCloseTo(0.3 * (1000 / 0.7), 6);
    w.enqueueAttack('a', { targetId: 'b' });
    const hitTicks: number[] = [];
    for (let i = 0; i < 20; i++) {
      w.step();
      if (hitsBy(w.drainEvents(), 'a').length) hitTicks.push(i);
    }
    // windup 428.6 ms → first hit on the tick starting at 450 ms (index 9)
    expect(hitTicks[0]).toBe(Math.ceil(attackWindupMs(a) / TICK_MS));
  });

  it('moving during windup cancels the attack (no damage), attack restarts after stopping', () => {
    const { w, a, b } = setup();
    tough(b);
    put(a, 800);
    put(b, 900);
    w.enqueueAttack('a', { targetId: 'b' });
    run(w, 3); // windup in progress (ends at ~430 ms)
    expect(a.windupEndsAt).toBeGreaterThan(w.timeMs);
    const ev = run(w, 20, () => move(w, 'a', 0, (w.tick % 2) * 2 - 1)); // jiggle in place
    expect(hitsBy(ev, 'a')).toHaveLength(0);
    expect(a.windupEndsAt).toBe(0);
    expect(a.attackTargetId).toBe('b');
    expect(a.attackReadyAt).toBeLessThanOrEqual(w.timeMs); // refunded
    const ev2 = run(w, 12);
    expect(hitsBy(ev2, 'a')).toHaveLength(1);
  });

  it('cancels the windup when the target escapes beyond range + leash', () => {
    const { w, a, b } = setup();
    tough(b);
    put(a, 800);
    put(b, 900);
    w.enqueueAttack('a', { targetId: 'b' });
    run(w, 2);
    expect(a.windupEndsAt).toBeGreaterThan(0);
    put(b, 800 + a.radius + b.radius + a.stats.attackRange + ATTACK_LEASH + 50);
    const ev = run(w, 1);
    expect(hitsBy(ev, 'a')).toHaveLength(0);
    expect(a.windupEndsAt).toBe(0);
  });
});

describe('damage', () => {
  it('physical damage = AD × 100 / (100 + armor) (shared mitigate)', () => {
    const { w, a, b } = setup('fighter', 'tank');
    put(a, 800);
    put(b, 900);
    w.enqueueAttack('a', { targetId: 'b' });
    const ev = run(w, 12);
    const hit = hitsBy(ev, 'a')[0]!;
    const expected = (62 * 100) / (100 + 35);
    expect(hit.data.amount).toBeCloseTo(expected, 9);
    expect(hit.data.amount).toBeCloseTo(mitigate(a.stats.ad, b.stats.armor), 9);
    expect(hit.data).toMatchObject({ targetId: 'b', damageType: 'physical', source: 'basic', absorbed: 0 });
    expect(b.hp).toBeCloseTo(650 - expected, 9);
  });

  it('fighter trait: a basic attack heals 3% of missing HP', () => {
    const { w, a, b } = setup('fighter', 'tank');
    tough(b);
    put(a, 800);
    put(b, 900);
    a.hp = 280; // missing 300
    w.enqueueAttack('a', { targetId: 'b' });
    const ev = run(w, 12);
    expect(hitsBy(ev, 'a')).toHaveLength(1);
    expect(a.hp).toBeCloseTo(280 + 300 * 0.03, 9);
    expect(ev.some((e) => e.type === 'heal' && e.data.targetId === 'a')).toBe(true);
  });

  it('non-fighters do not heal on basic attacks', () => {
    const { w, a, b } = setup('assassin', 'tank');
    tough(b);
    put(a, 800);
    put(b, 900);
    a.hp = 200;
    w.enqueueAttack('a', { targetId: 'b' });
    run(w, 12);
    expect(a.hp).toBe(200);
  });
});

describe('ranged basic attack – homing projectile', () => {
  it('fires after windup, flies at 1200 px/s and follows a moving target', () => {
    const { w, a, b } = setup('marksman', 'tank');
    tough(b);
    put(a, 400);
    put(b, 900);
    w.enqueueAttack('a', { targetId: 'b' });
    let seen = 0;
    const angles = new Set<number>();
    let hit: Extract<SimEvent, { type: 'damage' }> | undefined;
    let prev: { x: number; y: number } | undefined;
    for (let i = 0; i < 40 && !hit; i++) {
      move(w, 'b', 0, -1); // target runs north
      w.step();
      const p = [...w.projectiles.values()][0];
      if (p && !p.done) {
        seen++;
        angles.add(Math.round(p.angle * 1000));
        if (prev) expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeCloseTo((BASIC_PROJECTILE_SPEED * TICK_MS) / 1000, 6);
        prev = { x: p.x, y: p.y };
      }
      hit = hitsBy(w.drainEvents(), 'a')[0];
    }
    expect(hit).toBeDefined();
    expect(seen).toBeGreaterThanOrEqual(3);
    expect(angles.size).toBeGreaterThan(1); // it turned to follow
    expect(a.x).toBe(400); // in range: the marksman never moved
    // the projectile stays one sync at the impact point, then disappears
    const p = [...w.projectiles.values()][0]!;
    expect(p.done).toBe(true);
    expect(p.x).toBe(hit!.data.x);
    w.step();
    expect(w.projectiles.size).toBe(0);
  });

  it('fizzles when the target dies before impact', () => {
    const { w, a, b } = setup('marksman', 'tank');
    put(a, 400);
    put(b, 900);
    w.enqueueAttack('a', { targetId: 'b' });
    while (w.projectiles.size === 0) w.step();
    b.dead = true; // killed by someone else
    b.respawnAt = 1e9;
    const ev = run(w, 3);
    expect(hitsBy(ev, 'a')).toHaveLength(0);
    expect(w.projectiles.size).toBe(0);
  });
});

describe('death and respawn', () => {
  it('dies at 0 HP, untargetable, frozen, respawns after 6s + 1.5s × level at spawn with full HP', () => {
    const { w, a, b } = setup();
    put(a, 800);
    put(b, 900);
    b.hp = 10;
    a.kills = 0;
    w.enqueueAttack('a', { targetId: 'b' });
    let ev: SimEvent[] = [];
    let deathTime = -1;
    for (let i = 0; i < 40 && deathTime < 0; i++) {
      const t = w.timeMs;
      w.step();
      ev = w.drainEvents();
      if (ev.some((e) => e.type === 'death')) deathTime = t;
    }
    const death = ev.find((e) => e.type === 'death')!;
    expect(death.data).toMatchObject({ unitId: 'b', unitKind: 'hero', killerId: 'a', assistIds: [] });
    expect(b.dead).toBe(true);
    expect(b.hp).toBe(0);
    expect(b.respawnAt).toBe(deathTime + respawnTimeMs(1));
    expect(respawnTimeMs(1)).toBe(7500);
    expect(a.kills).toBe(1);
    expect(b.deaths).toBe(1);
    expect(a.attackTargetId).toBe(''); // lock released on death
    // cannot be targeted, cannot move
    w.enqueueAttack('a', { targetId: 'b' });
    w.enqueueAttack('a', { point: { x: b.x, y: b.y } });
    const bx = b.x;
    move(w, 'b', 1, 0);
    w.step();
    expect(a.attackTargetId).toBe('');
    expect(b.x).toBe(bx);
    // still dead one tick before respawnAt
    while (w.timeMs < b.respawnAt) {
      w.step();
      if (w.timeMs < b.respawnAt) expect(b.dead).toBe(true);
    }
    expect(b.dead).toBe(true);
    w.step(); // tick at respawnAt
    const ev2 = w.drainEvents();
    expect(b.dead).toBe(false);
    expect(b.hp).toBe(b.stats.maxHp);
    const spawn = TEST_MAP.bases.red.heroSpawns[b.spawnIndex]!;
    expect({ x: b.x, y: b.y }).toEqual(spawn);
    expect(ev2.find((e) => e.type === 'respawn')!.data).toEqual({ unitId: 'b', x: spawn.x, y: spawn.y });
  });

  it('credits assists to enemies who hit the victim in the last 10 s', () => {
    const w = new World({ map: TEST_MAP, seed: 1 });
    const a = w.addHero({ id: 'a', team: 'blue' });
    const c = w.addHero({ id: 'c', team: 'blue', heroClass: 'marksman' });
    const b = w.addHero({ id: 'b', team: 'red', heroClass: 'tank' });
    put(a, 800);
    put(c, 500, Y - 100);
    put(b, 900);
    w.enqueueAttack('a', { targetId: 'b' });
    w.enqueueAttack('c', { targetId: 'b' });
    let death: SimEvent | undefined;
    for (let i = 0; i < 2000 && !death; i++) {
      w.step();
      death = w.drainEvents().find((e) => e.type === 'death');
    }
    expect(death).toBeDefined();
    if (death?.type !== 'death') throw new Error('no death');
    const killer = death.data.killerId!;
    const other = killer === 'a' ? 'c' : 'a';
    expect(death.data.assistIds).toEqual([other]);
    expect(w.heroes.get(other)!.assists).toBe(1);
    expect(w.heroes.get(killer)!.kills).toBe(1);
  });
});

describe('fountain', () => {
  it('heals 10% max HP per second in the own fountain, not in the enemy one', () => {
    const { w, a, b } = setup();
    const fb = TEST_MAP.bases.blue.fountain;
    const fr = TEST_MAP.bases.red.fountain;
    put(a, fb.x, fb.y);
    put(b, fr.x + 400, fr.y + 400); // out of reach of a
    a.hp = 100;
    run(w, 20);
    expect(a.hp).toBeCloseTo(100 + a.stats.maxHp * FOUNTAIN_HEAL_PCT_PER_SEC, 6);
    run(w, 400);
    expect(a.hp).toBe(a.stats.maxHp); // capped
    // a red hero standing in the blue fountain does not heal
    const w2 = new World({ map: TEST_MAP, seed: 1 });
    const r = w2.addHero({ id: 'r', team: 'red' });
    noRegen(r);
    put(r, fb.x, fb.y);
    r.hp = 100;
    run(w2, 20);
    expect(r.hp).toBe(100);
  });
});

describe('soft separation between heroes', () => {
  it('pushes stacked heroes apart gradually (soft, max push per tick)', () => {
    const w = new World({ map: TEST_MAP, seed: 1 });
    const a = w.addHero({ id: 'a', team: 'blue' });
    const b = w.addHero({ id: 'b', team: 'blue' });
    const c = w.addHero({ id: 'c', team: 'red' });
    put(a, 800);
    put(b, 805);
    put(c, 800, Y + 3);
    let prev = [a, b, c].map((h) => ({ x: h.x, y: h.y }));
    for (let i = 0; i < 40; i++) {
      w.step();
      [a, b, c].forEach((h, k) => {
        expect(Math.hypot(h.x - prev[k]!.x, h.y - prev[k]!.y)).toBeLessThanOrEqual(SEPARATION_MAX_PUSH * 2 + 1e-9);
      });
      prev = [a, b, c].map((h) => ({ x: h.x, y: h.y }));
    }
    for (const [p, q] of [[a, b], [a, c], [b, c]] as const) {
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(p.radius + q.radius - 1);
    }
  });

  it('separates exactly stacked heroes and never pushes into walls', () => {
    const w = new World({ map: TEST_MAP, seed: 1 });
    const a = w.addHero({ id: 'a', team: 'blue' });
    const b = w.addHero({ id: 'b', team: 'red' });
    put(a, 48 + 22, Y); // against the west border wall
    put(b, 48 + 22, Y);
    run(w, 60);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(43);
    for (const h of [a, b]) expect(circleHitsWall(w.grid, h.x, h.y, h.radius)).toBe(false);
  });

  it('a walking hero can still squeeze past a standing one (not a hard wall)', () => {
    const w = new World({ map: TEST_MAP, seed: 1 });
    const a = w.addHero({ id: 'a', team: 'blue' });
    const b = w.addHero({ id: 'b', team: 'blue' });
    put(a, 700);
    put(b, 800);
    run(w, 30, () => move(w, 'a', 1, 0));
    expect(a.x).toBeGreaterThan(b.x);
  });
});

describe('1v1 bot fight', () => {
  /** Two scripted bots fight on the real map: random strafes (seeded) + attack lock. */
  function duel(seed: number) {
    const w = new World({ map: RIFT_MAP, seed });
    const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
    const b = w.addHero({ id: 'b', team: 'red', heroClass: 'marksman' });
    // meet in the middle of the bottom lane
    put(a, 40 * 48, 53 * 48);
    put(b, 47 * 48, 53 * 48);
    const rng = new Rng(seed ^ 0x9e3779b9);
    const log: string[] = [];
    let deaths = 0;
    let respawns = 0;
    for (let t = 0; t < 20 * 60 && respawns < 2; t++) {
      for (const h of [a, b]) {
        if (h.dead) continue;
        const enemy = h === a ? b : a;
        const r = rng.next();
        if (r < 0.1) move(w, h.id, rng.range(-1, 1), rng.range(-1, 1));
        else if (r < 0.3 && !enemy.dead) w.enqueueAttack(h.id, { targetId: enemy.id });
        else move(w, h.id, 0, 0);
      }
      w.step();
      for (const e of w.drainEvents()) {
        if (e.type === 'death') deaths++;
        if (e.type === 'respawn') respawns++;
        log.push(`${w.tick}:${e.type}:${JSON.stringify(e.data)}`);
      }
    }
    return { log, deaths, respawns, end: [a.x, a.y, a.hp, b.x, b.y, b.hp, a.kills, b.kills] };
  }

  it('fights to the death and respawns', () => {
    const r = duel(7);
    expect(r.deaths).toBeGreaterThanOrEqual(1);
    expect(r.respawns).toBeGreaterThanOrEqual(1);
  });

  it('same seed → identical fight; different seed → different fight', () => {
    const r1 = duel(123);
    const r2 = duel(123);
    expect(r1.log.length).toBeGreaterThan(10);
    expect(r2).toEqual(r1);
    expect(duel(124).log).not.toEqual(r1.log);
  });
});

describe('performance', () => {
  it('6 heroes brawling on the real map step well under 5 ms', () => {
    const w = new World({ map: RIFT_MAP, seed: 5 });
    const hs: SimHero[] = [];
    for (let i = 0; i < 6; i++) {
      const h = w.addHero({ id: `h${i}`, team: i < 3 ? 'blue' : 'red', heroClass: (['fighter', 'mage', 'marksman'] as const)[i % 3] });
      put(h, 40 * 48 + i * 30, 53 * 48 + (i % 2) * 20);
      hs.push(h);
    }
    const t0 = performance.now();
    const N = 1000;
    for (let s = 0; s < N; s++) {
      if (s % 10 === 0) for (const h of hs) w.enqueueAttack(h.id, { point: { x: 41 * 48, y: 53 * 48 } });
      w.step();
      w.drainEvents();
    }
    expect((performance.now() - t0) / N).toBeLessThan(5);
  });
});
