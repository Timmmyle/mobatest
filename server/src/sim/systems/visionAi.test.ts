/*
 * AI and commands respect team vision (fog / bushes, vision.ts): minions, towers, monsters, hero bots
 * and player attack / cast commands only act on units their team sees. Integration via World.step().
 */
import type { JungleCampDef, MapDef, MonsterDef, Stats } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { heroDef, ofType, put, skill, tough } from '../fixtures/skillKit';
import { TEST_MAP, tileCenter } from '../fixtures/testMap';
import { BOT_BUSH_MEMORY_MS, BUSH_ATTACK_REVEAL_MS, MONSTER_BUSH_FORGET_MS } from '../tuning';
import type { SimEvent, SimHero, SimNpc } from '../types';
import { World } from '../World';
import { spawnMinion } from './minions';

/**
 * TEST_MAP + bush B1 (cols 16–17, rows 14–16) next to a red outer tower at (20, 15) on lane 'bot',
 * and bush B2 (cols 8–9, rows 10–11) in the open middle, away from both lanes.
 */
const BUSH_MAP: MapDef = {
  ...TEST_MAP,
  id: 'test-bush-ai',
  tiles: TEST_MAP.tiles.map((row, r) => {
    let out = row;
    if (r >= 14 && r <= 16) out = out.slice(0, 16) + '""' + out.slice(18);
    if (r === 10 || r === 11) out = out.slice(0, 8) + '""' + out.slice(10);
    return out;
  }),
  towers: [{ id: 'red-bot-outer', team: 'red', lane: 'bot', tier: 'outer', pos: tileCenter(20, 15) }],
};
const IN_B1 = tileCenter(16, 15);
const IN_B2 = tileCenter(9, 10);

const at = (h: SimHero, p: { x: number; y: number }) => put(h, p.x, p.y);

function mk(opts: { heroDefs?: Record<string, ReturnType<typeof heroDef>> } = {}) {
  const w = new World({ map: BUSH_MAP, seed: 5, structures: true, minions: false, campDefs: {}, heroDefs: opts.heroDefs ?? {} });
  // tiny map: the nexus would reach the test positions
  for (const n of w.npcs.values()) if (n.kind === 'nexus') n.structure!.damage = 0;
  const events: SimEvent[] = [];
  const run = (n: number, each?: () => void) => {
    for (let i = 0; i < n; i++) {
      w.step();
      events.push(...w.drainEvents());
      each?.();
    }
  };
  return { w, events, run };
}

const towerShotsAt = (events: SimEvent[], id: string) =>
  ofType(events, 'damage').filter((e) => e.data.source === 'tower' && e.data.targetId === id);

describe('AI vision – minions and towers', () => {
  it('a minion ignores an enemy hero hidden in a bush, attacks it once it steps out', () => {
    const { w, run } = mk();
    const b = w.addHero({ id: 'b', team: 'blue', heroClass: 'fighter' });
    tough(b);
    at(b, IN_B2);
    const lane = BUSH_MAP.lanes.find((l) => l.id === 'bot')!;
    const p = tileCenter(9, 14); // 192px from the hero: within MINION_AGGRO_RANGE, outside BUSH_REVEAL_RANGE
    const m = spawnMinion(w, 'red', lane, 'ranged', p);
    m.stats = { ...m.stats, moveSpeed: 0 }; // stays put: only target choice is tested
    let targeted = false;
    run(40, () => {
      if (m.targetId === 'b') targeted = true;
    });
    expect(targeted).toBe(false);
    expect(w.vision.canSeeUnit('red', b)).toBe(false);
    // out of the bush (minion vision radius 800): seen and attacked
    at(b, tileCenter(9, 12));
    run(2);
    expect(m.targetId).toBe('b');
  });

  it('a minion drops a hero that hides in a bush and goes back to its lane', () => {
    const { w, run } = mk();
    const b = w.addHero({ id: 'b', team: 'blue', heroClass: 'fighter' });
    tough(b);
    at(b, tileCenter(9, 13));
    const lane = BUSH_MAP.lanes.find((l) => l.id === 'bot')!;
    const m = spawnMinion(w, 'red', lane, 'melee', tileCenter(9, 15));
    run(2);
    expect(m.targetId).toBe('b');
    at(b, IN_B2);
    run(2);
    expect(m.targetId).not.toBe('b'); // back to the lane (on this small map: the blue nexus in reach)
  });

  it('a tower ignores a hero hidden in a bush in its range', () => {
    const { w, events, run } = mk();
    const b = w.addHero({ id: 'b', team: 'blue', heroClass: 'fighter' });
    tough(b);
    at(b, IN_B1);
    const tower = w.npcs.get('red-bot-outer')!;
    run(60);
    expect(tower.targetId).toBe('');
    expect(towerShotsAt(events, 'b')).toHaveLength(0);
    // the same spot without the bush is in range: control
    at(b, tileCenter(18, 13));
    run(30);
    expect(towerShotsAt(events, 'b').length).toBeGreaterThan(0);
  });

  it('a hero attacking from a bush is revealed and targeted; it hides again BUSH_ATTACK_REVEAL_MS after it stops', () => {
    const { w, events, run } = mk();
    const b = w.addHero({ id: 'b', team: 'blue', heroClass: 'marksman' });
    tough(b);
    at(b, IN_B1);
    const tower = w.npcs.get('red-bot-outer')!;
    run(5);
    expect(tower.targetId).toBe('');
    w.enqueueAttack('b', { targetId: tower.id });
    let shotAt = -1;
    run(60, () => {
      if (shotAt < 0 && ofType(events, 'damage').some((e) => e.data.sourceId === 'b')) shotAt = w.timeMs;
    });
    expect(shotAt).toBeGreaterThan(0);
    expect(towerShotsAt(events, 'b').length).toBeGreaterThan(0);
    // stops attacking: unseen again after the reveal window → the tower drops it
    w.enqueueStopAttack('b');
    run(Math.ceil((BUSH_ATTACK_REVEAL_MS + 200) / 50));
    expect(w.vision.canSeeUnit('red', b)).toBe(false);
    expect(tower.targetId).toBe('');
    const shots = towerShotsAt(events, 'b').length;
    run(40);
    // at most one shot still in flight when it hid
    expect(towerShotsAt(events, 'b').length - shots).toBeLessThanOrEqual(1);
  });
});

describe('AI vision – hero bots', () => {
  it('does not chase or attack an enemy hero that entered a bush unseen (control: visible → attacked)', () => {
    const { w, run } = mk();
    const r = w.addHero({ id: 'r', team: 'red', heroClass: 'fighter' });
    const b = w.addHero({ id: 'b', team: 'blue', heroClass: 'fighter' });
    tough(b);
    at(r, tileCenter(9, 14));
    at(b, IN_B2); // already hidden when the bot shows up
    const bot = w.addBot('r', { lane: 'bot' });
    let targeted = false;
    let minDist = Infinity;
    run(60, () => {
      if (r.attackTargetId === 'b' || bot.hunt) targeted = true;
      minDist = Math.min(minDist, Math.hypot(r.x - b.x, r.y - b.y));
    });
    expect(targeted).toBe(false);
    expect(w.vision.canSeeUnit('red', b)).toBe(false);
    expect(minDist).toBeGreaterThan(150);

    // control: the same enemy standing in the open next to the bot is attacked
    const { w: w2, run: run2 } = mk();
    const r2 = w2.addHero({ id: 'r', team: 'red', heroClass: 'fighter' });
    const b2 = w2.addHero({ id: 'b', team: 'blue', heroClass: 'fighter' });
    tough(b2);
    at(r2, tileCenter(9, 14));
    at(b2, tileCenter(9, 12));
    w2.addBot('r', { lane: 'bot' });
    run2(10);
    expect(r2.attackTargetId).toBe('b');
  });

  it('a bot that saw an enemy slip into a bush checks the bush and finds it', () => {
    const { w, run } = mk();
    const r = w.addHero({ id: 'r', team: 'red', heroClass: 'fighter' });
    const b = w.addHero({ id: 'b', team: 'blue', heroClass: 'fighter' });
    tough(b);
    at(r, tileCenter(9, 14));
    at(b, tileCenter(9, 12)); // visible, one tile below bush B2
    const bot = w.addBot('r', { lane: 'bot' });
    run(6);
    expect(r.attackTargetId).toBe('b');
    at(b, IN_B2); // into the bush (deeper tile): hidden now
    run(2);
    expect(w.vision.canSeeUnit('red', b)).toBe(false);
    expect(bot.hunt?.id).toBe('b');
    let found = -1;
    run(Math.ceil(BOT_BUSH_MEMORY_MS / 50), () => {
      if (found < 0 && r.attackTargetId === 'b') found = w.timeMs;
    });
    expect(found).toBeGreaterThan(0);
    expect(w.vision.canSeeUnit('red', b)).toBe(true); // revealed by the bot standing in the same bush
  });

  it('forgets the bush after BOT_BUSH_MEMORY_MS and never checks it when low on HP', () => {
    const { w, run } = mk();
    const r = w.addHero({ id: 'r', team: 'red', heroClass: 'fighter' });
    const b = w.addHero({ id: 'b', team: 'blue', heroClass: 'fighter' });
    tough(b);
    at(r, tileCenter(9, 14));
    at(b, tileCenter(9, 12));
    const bot = w.addBot('r', { lane: 'bot' });
    run(4);
    r.hp = r.stats.maxHp * 0.4; // below BOT_BUSH_CHECK_HP, above BOT_RETREAT_HP (still laning)
    at(b, IN_B2);
    let minDist = Infinity;
    run(Math.ceil(BOT_BUSH_MEMORY_MS / 50) + 10, () => {
      minDist = Math.min(minDist, Math.hypot(r.x - b.x, r.y - b.y));
    });
    expect(bot.hunt).toBeNull();
    expect(w.vision.canSeeUnit('red', b)).toBe(false);
    expect(minDist).toBeGreaterThan(100);
  });
});

describe('commands – fog cheat guard', () => {
  it('attack / unit-targeted cast on a hidden enemy are ignored; skillshots still hit it', () => {
    const def = heroDef('t', {
      skills: {
        1: skill(1, [{ kind: 'target', filter: { team: 'enemy' }, effects: [{ type: 'damage', amount: { base: 30 }, damageType: 'magic' }] }], {
          targeting: 'unit',
          castRange: 600,
          cooldownMs: 0,
        }),
        2: skill(
          2,
          [{ kind: 'projectile', speed: 2000, range: 600, radius: 30, filter: { team: 'enemy' }, onHit: [{ type: 'damage', amount: { base: 40 }, damageType: 'magic' }] }],
          { targeting: 'direction', castRange: 600, cooldownMs: 0 },
        ),
      },
    });
    const { w, events, run } = mk({ heroDefs: { t: def } });
    const a = w.addHero({ id: 'a', team: 'blue', heroId: 't' });
    const e = w.addHero({ id: 'e', team: 'red', heroClass: 'fighter' });
    tough(e);
    a.skillRanks = [1, 1, 0];
    at(a, tileCenter(9, 13));
    at(e, IN_B2); // 3 tiles away, hidden in the bush
    run(1);
    w.enqueueAttack('a', { targetId: 'e' });
    run(1);
    expect(a.attackTargetId).toBe('');
    w.enqueueAttack('a', { point: { x: e.x, y: e.y } });
    run(1);
    expect(a.attackTargetId).toBe('');
    w.enqueueCast('a', { slot: 1, point: { x: e.x, y: e.y }, targetId: 'e' });
    run(1);
    expect(ofType(events, 'castFailed').map((x) => x.data.reason)).toContain('noTarget');
    expect(ofType(events, 'damage').filter((x) => x.data.targetId === 'e')).toHaveLength(0);
    // ground-targeted skillshot: hits what it touches, seen or not
    w.enqueueCast('a', { slot: 2, point: { x: e.x, y: e.y } });
    run(10);
    expect(ofType(events, 'damage').filter((x) => x.data.targetId === 'e').length).toBeGreaterThan(0);
    // visible again: the attack command works
    at(e, tileCenter(9, 12));
    run(1);
    w.enqueueAttack('a', { targetId: 'e' });
    run(1);
    expect(a.attackTargetId).toBe('e');
  });

  it('an attack lock drops when the target hides in a bush', () => {
    const { w, run } = mk();
    const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
    const e = w.addHero({ id: 'e', team: 'red', heroClass: 'fighter' });
    tough(e);
    at(a, tileCenter(9, 14));
    at(e, tileCenter(9, 12));
    w.enqueueAttack('a', { targetId: 'e' });
    run(2);
    expect(a.attackTargetId).toBe('e');
    at(e, IN_B2);
    run(2);
    expect(a.attackTargetId).toBe('');
  });
});

describe('AI vision – jungle monsters', () => {
  const stats = (maxHp: number): Stats => ({
    maxHp, ad: 10, ap: 0, armor: 0, mr: 0, attackSpeed: 1, attackRange: 100, moveSpeed: 0, cdr: 0, lifesteal: 0,
  });
  const mon: MonsterDef = { id: 'm', name: 'm', stats: stats(2000), collisionRadius: 20, spriteSize: 32, basicAttack: { type: 'melee', windupMs: 100 }, xp: 10, gold: 10 };
  const DEFS: Record<string, JungleCampDef> = {
    pack: { id: 'pack', kind: 'normal', name: 'pack', monsters: [mon], firstSpawnMs: 0, respawnMs: 5000 },
  };

  function camp() {
    const map: MapDef = { ...BUSH_MAP, camps: [{ id: 'c1', campDefId: 'pack', pos: tileCenter(9, 13) }] };
    const w = new World({ map, seed: 2, structures: false, minions: false, campDefs: DEFS });
    const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'marksman' });
    tough(a);
    w.step();
    const c = w.camps[0]!;
    const m = w.npcs.get(c.alive[0]!) as SimNpc;
    return { w, a, c, m };
  }

  it('a camp gives up on an attacker hidden in a bush once its last hit is old', () => {
    const { w, a, c, m } = camp();
    at(a, IN_B2); // 2–3 tiles from the monster: not in the bush, > BUSH_REVEAL_RANGE
    m.hp -= 100; // it was hit from the bush...
    c.aggro.set('a', w.timeMs);
    w.step();
    expect(m.targetId).toBe('a');
    c.aggro.set('a', w.timeMs - MONSTER_BUSH_FORGET_MS - 100); // ...long ago, and stopped
    w.step();
    expect(c.aggro.size).toBe(0);
    expect(m.monster!.returning).toBe(true);
  });

  it('a recent hit keeps the camp engaged; outside the bush it is never forgotten', () => {
    const { w, a, c, m } = camp();
    at(a, IN_B2);
    c.aggro.set('a', w.timeMs);
    w.step();
    expect(c.aggro.has('a')).toBe(true);
    expect(m.monster!.returning).toBe(false);
    at(a, tileCenter(12, 13));
    c.aggro.set('a', w.timeMs - MONSTER_BUSH_FORGET_MS - 100);
    w.step();
    expect(c.aggro.has('a')).toBe(true);
  });
});
