/*
 * T3.1 integration tests – one per SkillAction block (ARCHITECTURE §6.3), through World.step().
 */
import { afterEach, describe, expect, it } from 'vitest';
import { TICK_MS, mitigate, type SkillAction } from '@rift/shared';
import { customActions } from '../custom';
import { ROW_Y, damageTo, harness, heroDef, ofType, put, skill } from '../fixtures/skillKit';
import { tileCenter } from '../fixtures/testMap';

const dmg = (base: number) => ({ type: 'damage' as const, damageType: 'true' as const, amount: { base } });
const R = { x: 2000, y: ROW_Y }; // aim to the right (+x)
const L = { x: 0, y: ROW_Y }; // aim to the left

function one(actions: SkillAction[], extra: Parameters<typeof skill>[2] = {}) {
  return heroDef('h', { skills: { 1: skill(1, actions, extra) } });
}

describe('projectile', () => {
  it('flies, hits the first enemy only, stops there and is synced with fx = skill id', () => {
    const h = harness(one([{ kind: 'projectile', speed: 1000, range: 900, radius: 20, filter: { team: 'enemy' }, onHit: [dmg(100)] }]));
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 800);
    c.stats = { ...c.stats, maxHp: 1e6 };
    c.hp = 1e6;
    const fx = ofType(h.cast(h.a, 1, R), 'castFx');
    expect(fx[0]!.data).toMatchObject({ kind: 'projectile', speed: 1000, skillId: 't_1', slot: 1 });
    const shot = [...h.w.skillShots.values()][0]!;
    expect(shot.fx).toBe('t_1');
    h.run(12);
    expect(damageTo(h.events, 'b')).toBe(100);
    expect(damageTo(h.events, 'c')).toBe(0);
    expect(h.w.skillShots.size).toBe(0);
  });

  it('pierce hits every unit on the line; range limits the flight', () => {
    const h = harness(one([{ kind: 'projectile', speed: 2000, range: 500, radius: 20, pierce: true, filter: { team: 'enemy' }, onHit: [dmg(10)] }]));
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 870);
    const far = h.w.addHero({ id: 'far', team: 'red', heroClass: 'fighter' });
    put(far, 1000); // 600 px away: beyond range 500 + radii
    h.cast(h.a, 1, R);
    h.run(10);
    expect(damageTo(h.events, 'b')).toBe(10);
    expect(damageTo(h.events, 'c')).toBe(10);
    expect(damageTo(h.events, 'far')).toBe(0);
  });

  it('stops at walls (and passes them with stopAtWalls:false)', () => {
    // vertical wall col 22 rows 2–9; heroes on row 5
    const y = tileCenter(0, 5).y;
    for (const stop of [true, false]) {
      const h = harness(one([{ kind: 'projectile', speed: 2000, range: 900, radius: 10, stopAtWalls: stop, filter: { team: 'enemy' }, onHit: [dmg(10)] }]));
      put(h.a, tileCenter(18, 5).x, y);
      put(h.b, tileCenter(25, 5).x, y);
      h.cast(h.a, 1, { x: 2000, y });
      h.run(10);
      expect(damageTo(h.events, 'b')).toBe(stop ? 0 : 10);
    }
  });

  it('explode hits around the stop point; onEnd runs with ctx.point = stop point (dash to it)', () => {
    const h = harness(
      one([
        {
          kind: 'projectile',
          speed: 2000,
          range: 600,
          radius: 20,
          filter: { team: 'enemy' },
          onHit: [],
          explode: { radius: 120, filter: { team: 'enemy' }, onHit: [dmg(50)] },
          onEnd: [{ kind: 'dash', to: 'point', speed: 3000 }],
        },
      ]),
    );
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 700, ROW_Y + 90); // next to b, not on the path
    h.cast(h.a, 1, R);
    h.run(10);
    expect(damageTo(h.events, 'b')).toBe(50);
    expect(damageTo(h.events, 'c')).toBe(50);
    // a dashed to where the projectile stopped (touching b) and the separation pushes a little
    expect(h.a.x).toBeGreaterThan(600);
  });
});

describe('line / circle / cone', () => {
  it('line hits along the aim, width counts, cut by walls', () => {
    const h = harness(one([{ kind: 'line', length: 600, width: 40, filter: { team: 'enemy' }, onHit: [dmg(10)] }]));
    const side = h.w.addHero({ id: 's', team: 'red', heroClass: 'fighter' });
    put(side, 600, ROW_Y + 100); // 100 px off the line > 20 + 22
    h.cast(h.a, 1, R);
    expect(damageTo(h.events, 'b')).toBe(10);
    expect(damageTo(h.events, 's')).toBe(0);
    const fx = ofType(h.events, 'castFx')[0]!.data;
    expect(fx.kind).toBe('line');
    expect(fx.to!.x).toBeCloseTo(1000);

    const y = tileCenter(0, 5).y;
    const h2 = harness(one([{ kind: 'line', length: 600, width: 40, filter: { team: 'enemy' }, onHit: [dmg(10)] }]));
    put(h2.a, tileCenter(19, 5).x, y);
    put(h2.b, tileCenter(24, 5).x, y);
    h2.cast(h2.a, 1, { x: 2000, y });
    expect(damageTo(h2.events, 'b')).toBe(0);
  });

  it('circle at point hits units overlapping the radius; maxTargets keeps the nearest', () => {
    const h = harness(
      one([{ kind: 'circle', radius: 100, at: 'point', filter: { team: 'enemy' }, maxTargets: 1, onHit: [dmg(10)] }], { targeting: 'point', castRange: 800 }),
    );
    const c = h.w.addHero({ id: 'c', team: 'red', heroClass: 'fighter' });
    put(c, 800);
    h.cast(h.a, 1, { x: 710, y: ROW_Y });
    expect(damageTo(h.events, 'b')).toBe(10);
    expect(damageTo(h.events, 'c')).toBe(0);
  });

  it('cone hits in front within the angle, not behind or outside', () => {
    const h = harness(one([{ kind: 'cone', radius: 250, angleDeg: 100, filter: { team: 'enemy' }, onHit: [dmg(10)] }]));
    put(h.b, 600);
    const behind = h.w.addHero({ id: 'bh', team: 'red', heroClass: 'fighter' });
    put(behind, 250);
    const wide = h.w.addHero({ id: 'wd', team: 'red', heroClass: 'fighter' });
    put(wide, 420, ROW_Y + 200); // ~84° off the aim
    h.cast(h.a, 1, R);
    expect(damageTo(h.events, 'b')).toBe(10);
    expect(damageTo(h.events, 'bh')).toBe(0);
    expect(damageTo(h.events, 'wd')).toBe(0);
  });

  it('allies and self are excluded unless the filter says so; onCaster gets perHit', () => {
    const h = harness(
      one([
        {
          kind: 'circle',
          radius: 400,
          at: 'caster',
          filter: { team: 'ally', includeSelf: true },
          onHit: [{ type: 'shield', amount: { base: 10 }, durationMs: 1000, key: 'k' }],
          onCaster: [{ type: 'heal', amount: { perHit: 5 } }],
        },
      ]),
    );
    const ally = h.w.addHero({ id: 'al', team: 'blue', heroClass: 'fighter' });
    put(ally, 500);
    h.a.hp = 100;
    h.cast(h.a, 1, R);
    expect(h.a.shields).toHaveLength(1);
    expect(ally.shields).toHaveLength(1);
    expect(h.b.shields).toHaveLength(0);
    expect(h.a.hp).toBe(110); // 2 hits × 5
  });
});

describe('self / target', () => {
  it('self applies to the caster; target applies to the picked unit', () => {
    const def = heroDef('h', {
      skills: {
        1: skill(1, [{ kind: 'self', effects: [{ type: 'shield', amount: { base: 50 }, durationMs: 1000 }] }]),
        2: skill(2, [{ kind: 'target', filter: { team: 'enemy' }, effects: [dmg(30)] }], { targeting: 'unit', castRange: 400 }),
      },
    });
    const h = harness(def);
    h.cast(h.a, 1, R);
    expect(h.a.shields[0]!.amount).toBe(50);
    h.cast(h.a, 2, { x: h.b.x + 50, y: ROW_Y }); // no targetId: nearest to cursor within 120
    expect(damageTo(h.events, 'b')).toBe(30);
  });
});

describe('dash / blink / leapToTarget', () => {
  it('dash aim moves `distance` at `speed`, hits along the path once, then continues the script', () => {
    const h = harness(
      one([
        { kind: 'dash', to: 'aim', distance: 300, speed: 1200, filter: { team: 'enemy' }, onHitAlongPath: [dmg(10)], hitRadius: 30 },
        { kind: 'self', effects: [{ type: 'shield', amount: { base: 10 }, durationMs: 2000 }] },
      ]),
    );
    put(h.b, 550, ROW_Y + 40);
    h.cast(h.a, 1, R);
    expect(h.a.shields).toHaveLength(0); // still dashing
    h.run(8);
    expect(h.a.x).toBeCloseTo(700, 0);
    expect(damageTo(h.events, 'b')).toBe(10);
    expect(h.a.shields).toHaveLength(1);
  });

  it('dash awayFromAim goes backwards and stops at walls', () => {
    const h = harness(one([{ kind: 'dash', to: 'awayFromAim', distance: 350, speed: 1400 }]));
    put(h.a, 500);
    h.cast(h.a, 1, R);
    h.run(8);
    expect(h.a.x).toBeCloseTo(150, 0); // 500 − 350
    const h2 = harness(one([{ kind: 'dash', to: 'aim', distance: 1000, speed: 2000 }]));
    put(h2.a, 200);
    h2.cast(h2.a, 1, L);
    h2.run(10);
    expect(h2.a.x).toBeGreaterThanOrEqual(48 + 22 - 0.01); // left border wall
    expect(h2.a.motion).toBeNull();
  });

  it('blink teleports instantly (up to distance, toward the cursor) and runs onArrive', () => {
    const h = harness(
      one([{ kind: 'blink', to: 'aim', distance: 400, onArrive: [{ kind: 'circle', radius: 80, at: 'caster', filter: { team: 'enemy' }, onHit: [dmg(5)] }] }]),
    );
    put(h.b, 820);
    h.cast(h.a, 1, R);
    expect(Math.abs(h.a.x - 800)).toBeLessThan(8); // soft separation with b may push a few px
    expect(damageTo(h.events, 'b')).toBe(5);
    const h2 = harness(one([{ kind: 'blink', to: 'aim', distance: 400 }]));
    h2.cast(h2.a, 1, { x: 550, y: ROW_Y });
    expect(h2.a.x).toBeCloseTo(550);
  });

  it('blink behindTarget lands on the far side of the target facing', () => {
    const h = harness(heroDef('h', { skills: { 1: skill(1, [{ kind: 'blink', to: 'behindTarget', distance: 600 }], { targeting: 'unit', castRange: 600 }) } }));
    h.b.facing = Math.PI; // b looks at a (left)
    h.cast(h.a, 1, { x: h.b.x, y: ROW_Y }, 'b');
    expect(h.a.x).toBeGreaterThan(h.b.x);
  });

  it('leapToTarget follows the target, is untargetable meanwhile, then applies onLand', () => {
    const h = harness(
      heroDef('h', {
        skills: { 3: skill(3, [{ kind: 'leapToTarget', speed: 1400, onLand: [dmg(77)] }], { targeting: 'unit', castRange: 600 }) },
      }),
    );
    h.cast(h.a, 3, { x: 700, y: ROW_Y }, 'b');
    expect(h.a.motion?.untargetable).toBe(true);
    h.b.x = 760; // target walks away: the leap follows
    h.run(10);
    expect(h.a.motion).toBeNull();
    expect(damageTo(h.events, 'b')).toBe(77);
    expect(Math.abs(h.a.x - h.b.x)).toBeLessThan(80);
  });
});

describe('delay / channel', () => {
  it('delay waits `ms`, telegraphs, and keeps the point locked at cast time', () => {
    const h = harness(
      one(
        [
          { kind: 'delay', ms: 1000, telegraph: { radius: 250, at: 'point' } },
          { kind: 'circle', radius: 250, at: 'point', filter: { team: 'enemy' }, onHit: [dmg(300)] },
        ],
        { targeting: 'point', castRange: 900 },
      ),
    );
    const fx = ofType(h.cast(h.a, 1, { x: 700, y: ROW_Y }), 'castFx')[0]!.data;
    expect(fx).toMatchObject({ kind: 'delay', radius: 250, durationMs: 1000 });
    expect(fx.to).toEqual({ x: 700, y: ROW_Y });
    h.a.x = 150; // caster walks away: the meteor still lands at the locked point
    h.run(18);
    expect(damageTo(h.events, 'b')).toBe(0);
    h.run(2);
    expect(damageTo(h.events, 'b')).toBe(300);
  });

  it('channel ticks, roots the caster, completes with onComplete', () => {
    const h = harness(
      one([
        {
          kind: 'channel',
          durationMs: 1000,
          tickMs: 250,
          onTick: [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [dmg(1)] }],
          onComplete: [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [dmg(100)] }],
        },
      ]),
    );
    h.cast(h.a, 1, R);
    expect(h.a.channel).not.toBeNull();
    h.w.enqueueInput('a', { seq: 1, move: { x: 1, y: 0 }, aim: R });
    h.run(1);
    expect(h.a.x).toBe(400); // rootSelf
    h.run(25);
    expect(damageTo(h.events, 'b')).toBe(4 + 100);
    expect(h.a.channel).toBeNull();
  });

  it('channel interrupted by CC skips onComplete; attackSpeedTicks + live aim', () => {
    const h = harness(
      one([
        {
          kind: 'channel',
          durationMs: 1000,
          tickMs: 250,
          onComplete: [{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [dmg(100)] }],
        },
      ]),
    );
    h.cast(h.a, 1, R);
    h.a.statuses.push({ type: 'stun', endsAt: h.w.timeMs + 500, sourceId: 'b', power: 0, key: '' });
    h.run(30);
    expect(h.a.channel).toBeNull();
    expect(damageTo(h.events, 'b')).toBe(0);

    const h2 = harness(
      one([
        {
          kind: 'channel',
          durationMs: 1000,
          aim: 'live',
          attackSpeedTicks: 4,
          onTick: [{ kind: 'line', length: 800, width: 40, filter: { team: 'enemy' }, onHit: [dmg(1)] }],
        },
      ]),
    );
    h2.a.stats = { ...h2.a.stats, attackSpeed: 1 }; // 4 ticks/s → 4 shots in 1s
    h2.cast(h2.a, 1, L); // aim away from b
    h2.w.enqueueInput('a', { seq: 1, move: { x: 0, y: 0 }, aim: R }); // cursor moves onto b
    h2.run(25);
    expect(damageTo(h2.events, 'b')).toBe(3); // first shot went left
  });
});

describe('zone', () => {
  it('onEnter once, onTick every tickMs, whileInside slow dropped right after leaving', () => {
    const h = harness(
      one(
        [
          {
            kind: 'zone',
            shape: { type: 'circle', radius: 150 },
            at: 'point',
            durationMs: 2000,
            tickMs: 500,
            groups: [
              {
                filter: { team: 'enemy' },
                onEnter: [dmg(50)],
                onTick: [dmg(1)],
                whileInside: [{ type: 'status', status: 'slow', power: 0.4, durationMs: 0 }],
              },
            ],
          },
        ],
        { targeting: 'point', castRange: 900 },
      ),
    );
    h.cast(h.a, 1, { x: 700, y: ROW_Y });
    expect(h.w.zones.size).toBe(1);
    expect(damageTo(h.events, 'b')).toBe(50);
    h.run(2);
    expect(h.b.statuses.some((s) => s.type === 'slow')).toBe(true);
    expect(h.b.stats.moveSpeed).toBeCloseTo(340 * 0.6);
    h.run(9); // 550 ms after creation: one tick happened
    expect(damageTo(h.events, 'b')).toBe(51);
    put(h.b, 1100); // leaves
    h.run(2);
    expect(h.b.statuses.some((s) => s.type === 'slow')).toBe(false);
    expect(h.b.stats.moveSpeed).toBe(340);
    h.run(40);
    expect(h.w.zones.size).toBe(0);
  });

  it('rect acrossAim is perpendicular to the aim (angle = long side); followCaster + offset moves with the caster', () => {
    const h = harness(
      one(
        [
          {
            kind: 'zone',
            shape: { type: 'rect', length: 400, width: 60, orientation: 'acrossAim' },
            at: 'point',
            durationMs: 1000,
            groups: [{ filter: { team: 'enemy' }, onEnter: [dmg(1)] }],
          },
        ],
        { targeting: 'point', castRange: 900 },
      ),
    );
    put(h.b, 600, ROW_Y + 150); // inside the wall (perpendicular, 150 < 200)
    h.cast(h.a, 1, { x: 600, y: ROW_Y });
    const z = [...h.w.zones.values()][0]!;
    expect(Math.abs(Math.cos(z.angle))).toBeLessThan(1e-9);
    expect(damageTo(h.events, 'b')).toBe(1);

    const h2 = harness(
      one([
        {
          kind: 'zone',
          shape: { type: 'rect', length: 200, width: 40, orientation: 'acrossAim' },
          at: 'caster',
          offset: 60,
          followCaster: true,
          durationMs: 3000,
          blocksProjectiles: 'enemy',
          groups: [],
        },
      ]),
    );
    h2.cast(h2.a, 1, R);
    put(h2.a, 300);
    h2.run(1);
    const z2 = [...h2.w.zones.values()][0]!;
    expect(z2.x).toBeCloseTo(360);
  });

  it('blocksProjectiles destroys enemy projectiles (skill and basic)', () => {
    const shield = heroDef('sh', {
      skills: {
        1: skill(1, [
          {
            kind: 'zone',
            shape: { type: 'rect', length: 300, width: 40, orientation: 'acrossAim' },
            at: 'caster',
            offset: 80,
            durationMs: 3000,
            blocksProjectiles: 'enemy',
            groups: [],
          },
        ]),
      },
    });
    const shooter = heroDef('gun', {
      ranged: true,
      skills: { 1: skill(1, [{ kind: 'projectile', speed: 1500, range: 900, radius: 10, filter: { team: 'enemy' }, onHit: [dmg(10)] }]) },
    });
    const h = harness(shield, shooter);
    h.b.skillRanks = [1, 1, 1];
    h.cast(h.a, 1, R);
    h.cast(h.b, 1, L);
    h.w.enqueueAttack('b', { targetId: 'a' });
    h.b.stats = { ...h.b.stats, attackRange: 600 };
    h.run(30);
    expect(damageTo(h.events, 'a')).toBe(0);
  });

  it('trap: hidden, arms after armMs, triggers once on enemy entry and is consumed; maxActive keeps the newest', () => {
    const trap: SkillAction = {
      kind: 'zone',
      shape: { type: 'circle', radius: 60 },
      at: 'point',
      durationMs: 30000,
      hiddenFromEnemies: true,
      maxActive: 2,
      trigger: { filter: { team: 'enemy', kinds: ['hero'] }, consume: true, armMs: 500 },
      groups: [{ filter: { team: 'enemy' }, onEnter: [{ type: 'status', status: 'root', durationMs: 1000 }] }],
    };
    const h = harness(one([trap], { targeting: 'point', castRange: 900, cooldownMs: 0 }));
    h.cast(h.a, 1, { x: 700, y: ROW_Y }); // right on b, but not armed yet
    h.run(5);
    expect(h.b.statuses.some((s) => s.type === 'root')).toBe(false);
    h.run(6);
    expect(h.b.statuses.some((s) => s.type === 'root')).toBe(true);
    expect(h.w.zones.size).toBe(0);
    for (const x of [1000, 1100, 1200]) h.cast(h.a, 1, { x, y: ROW_Y - 200 });
    expect(h.w.zones.size).toBe(2);
    expect([...h.w.zones.values()].map((z) => Math.round(z.x)).sort()).toEqual([1100, 1200]); // oldest removed
    expect([...h.w.zones.values()].every((z) => z.action.hiddenFromEnemies && z.armed)).toBe(true);
  });

  it('onUnitDeath fires for units dying inside (summon at the dead unit)', () => {
    const def = heroDef('nec', {
      summons: [
        {
          id: 'skel',
          name: 'Skeleton',
          stats: { maxHp: 200, ad: 20, ap: 0, armor: 0, mr: 0, attackSpeed: 1, attackRange: 50, moveSpeed: 300, cdr: 0, lifesteal: 0 },
          collisionRadius: 16,
          basicAttack: { type: 'melee', windupMs: 100 },
          ai: 'attackNearest',
        },
      ],
      skills: {
        1: skill(
          1,
          [
            {
              kind: 'zone',
              shape: { type: 'circle', radius: 200 },
              at: 'point',
              durationMs: 3000,
              tickMs: 100,
              groups: [{ filter: { team: 'enemy' }, onTick: [dmg(200)] }],
              onUnitDeath: { filter: { team: 'enemy', kinds: ['hero'] }, effects: [{ type: 'summon', summonId: 'skel', count: 1, durationMs: 5000, at: 'target' }] },
            },
          ],
          { targeting: 'point', castRange: 900 },
        ),
      },
    });
    const h = harness(def, undefined, { fragile: true });
    h.cast(h.a, 1, { x: 700, y: ROW_Y });
    for (let i = 0; i < 40 && !h.b.dead; i++) h.run(1);
    expect(h.b.dead).toBe(true);
    expect(h.w.summons.size).toBe(1);
    const s = [...h.w.summons.values()][0]!;
    expect(s.team).toBe('blue');
    expect(Math.abs(s.x - 700)).toBeLessThan(5);
  });
});

describe('custom', () => {
  afterEach(() => {
    delete customActions['test_custom'];
  });

  it('unknown custom id is a no-op; a registered handler runs with the context', () => {
    const h = harness(one([{ kind: 'custom', id: 'test_custom', params: { n: 3 } }]));
    expect(() => h.cast(h.a, 1, R)).not.toThrow();
    let seen = 0;
    customActions['test_custom'] = (_w, a, ctx) => {
      seen = Number(a.params?.n) + (ctx.casterId === 'a' ? 1 : 0);
    };
    h.run(Math.ceil(5000 / TICK_MS));
    h.cast(h.a, 1, R);
    expect(seen).toBe(4);
  });
});

describe('mitigation sanity', () => {
  it('physical damage of a block goes through armor', () => {
    const h = harness(one([{ kind: 'circle', radius: 600, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'physical', amount: { base: 100 } }] }]));
    h.cast(h.a, 1, R);
    expect(damageTo(h.events, 'b')).toBeCloseTo(mitigate(100, h.b.stats.armor));
  });
});
