import { NEXUS_HP, START_GOLD, TOWER_GOLD_TEAM, TOWER_STATS, mitigate, towerDamage, type MapDef } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { heroDef, ofType, put, skill, tough } from '../fixtures/skillKit';
import { TEST_MAP, tileCenter } from '../fixtures/testMap';
import { STRUCTURE_ARMOR, TOWER_RADIUS } from '../tuning';
import type { SimEvent, SimHero, SimNpc } from '../types';
import { World } from '../World';

/** TEST_MAP with towers: red outer/inner on lane 'bot', red base guard, one blue outer. */
const TOWER_MAP: MapDef = {
  ...TEST_MAP,
  id: 'test-towers',
  towers: [
    { id: 'red-bot-outer', team: 'red', lane: 'bot', tier: 'outer', pos: tileCenter(20, 15) },
    { id: 'red-bot-inner', team: 'red', lane: 'bot', tier: 'inner', pos: tileCenter(26, 12) },
    { id: 'red-base-nexus', team: 'red', lane: 'base', tier: 'nexus', pos: tileCenter(24, 5) },
    { id: 'blue-bot-outer', team: 'blue', lane: 'bot', tier: 'outer', pos: tileCenter(4, 4) },
  ],
};
const OUTER = tileCenter(20, 15);

function mk(defs: Record<string, ReturnType<typeof heroDef>> = {}) {
  const w = new World({ map: TOWER_MAP, seed: 3, heroDefs: defs, campDefs: {} });
  const events: SimEvent[] = [];
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      w.step();
      events.push(...w.drainEvents());
    }
  };
  const npc = (id: string) => w.npcs.get(id)!;
  return { w, events, run, npc };
}

/** Shots of the red outer tower (other towers may reach the same spot). */
const towerHits = (events: SimEvent[], targetId?: string) =>
  ofType(events, 'damage').filter(
    (e) => e.data.source === 'tower' && e.data.sourceId === 'red-bot-outer' && (!targetId || e.data.targetId === targetId),
  );

function far(h: SimHero): void {
  put(h, 3 * 48, 2 * 48); // top-left corner, outside every red tower range
}

describe('structures – spawn', () => {
  it('spawns map towers + one nexus per team; maps without towers spawn none', () => {
    const { w } = mk();
    expect([...w.npcs.values()].filter((n) => n.kind === 'tower')).toHaveLength(4);
    const nexus = [...w.npcs.values()].filter((n) => n.kind === 'nexus');
    expect(nexus.map((n) => n.team).sort()).toEqual(['blue', 'red']);
    expect(nexus[0]!.hp).toBe(NEXUS_HP);
    const t = w.npcs.get('red-bot-outer')!;
    expect(t.hp).toBe(TOWER_STATS.outer.maxHp);
    expect(t.stats.armor).toBe(STRUCTURE_ARMOR);
    expect(w.obstacles).toHaveLength(6);
    expect(new World({ map: TEST_MAP }).npcs.size).toBe(0);
  });
});

describe('structures – tower AI', () => {
  it('shoots an enemy hero in range once per second, +25% per consecutive shot; ignores heroes out of range', () => {
    const { w, events, run } = mk();
    const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
    tough(a);
    put(a, OUTER.x - 400, OUTER.y);
    run(70); // 3.5 s
    const hits = towerHits(events, 'a');
    expect(hits.length).toBeGreaterThanOrEqual(3);
    const armor = a.stats.armor;
    hits.slice(0, 3).forEach((e, i) => expect(e.data.amount).toBeCloseTo(mitigate(towerDamage(TOWER_STATS.outer.damage, i), armor), 6));
    // one shot per second
    expect(hits.length).toBeLessThanOrEqual(4);

    const o = mk();
    const b = o.w.addHero({ id: 'b', team: 'blue', heroClass: 'fighter' });
    tough(b);
    put(b, OUTER.x - (TOWER_STATS.outer.range + TOWER_RADIUS + 22 + 20), OUTER.y);
    o.run(60);
    expect(towerHits(o.events)).toHaveLength(0);
  });

  it('switches to an enemy hero that damages an allied hero in range, ramp restarts on the new target', () => {
    const { w, events, run } = mk();
    const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
    const c = w.addHero({ id: 'c', team: 'blue', heroClass: 'fighter' });
    const b = w.addHero({ id: 'b', team: 'red', heroClass: 'fighter' });
    for (const h of [a, b, c]) tough(h);
    put(a, OUTER.x - 300, OUTER.y);
    put(b, OUTER.x - 200, OUTER.y + 120);
    far(c);
    run(45); // a is shot ~3 times
    const before = towerHits(events, 'a').length;
    expect(before).toBeGreaterThanOrEqual(2);
    put(c, b.x - 60, b.y);
    w.enqueueAttack('c', { targetId: 'b' });
    run(60);
    const onC = towerHits(events, 'c');
    expect(onC.length).toBeGreaterThanOrEqual(2);
    expect(onC[0]!.data.amount).toBeCloseTo(mitigate(TOWER_STATS.outer.damage, c.stats.armor), 6);
    expect(onC[1]!.data.amount).toBeCloseTo(mitigate(towerDamage(TOWER_STATS.outer.damage, 1), c.stats.armor), 6);
    // a is no longer shot once the tower switched (at most the shot already in flight)
    expect(towerHits(events, 'a').length).toBeLessThanOrEqual(before + 1);
    expect(w.npcs.get('red-bot-outer')!.targetId).toBe('c');
  });

  it('prefers non-hero enemies (summon) over heroes', () => {
    const pet = { id: 'pet', name: 'pet', stats: { maxHp: 1e6, ad: 1, ap: 0, armor: 0, mr: 0, attackSpeed: 1, attackRange: 100, moveSpeed: 0, cdr: 0, lifesteal: 0 }, collisionRadius: 16, basicAttack: { type: 'melee' as const, windupMs: 0 }, ai: 'none' as const };
    const def = heroDef('summoner', {
      skills: { 1: skill(1, [{ kind: 'self', effects: [{ type: 'summon', summonId: 'pet', count: 1, durationMs: 60000, at: 'caster' }] }]) },
      summons: [pet],
    });
    const { w, events, run } = mk({ summoner: def });
    const a = w.addHero({ id: 'a', team: 'blue', heroId: 'summoner' });
    tough(a);
    a.skillRanks = [1, 0, 0];
    put(a, OUTER.x - 900, OUTER.y); // out of range while casting
    w.enqueueCast('a', { slot: 1, point: { x: OUTER.x, y: OUTER.y } });
    run(1);
    const s = [...w.summons.values()][0]!;
    put(s, OUTER.x - 450, OUTER.y); // in range, farther than the hero
    put(a, OUTER.x - 200, OUTER.y);
    run(30);
    const hits = towerHits(events);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((e) => e.data.targetId === s.id)).toBe(true);
  });
});

describe('structures – protection order, rewards, victory', () => {
  const kill = (w: World, id: string, by = 'a') =>
    w.queueDamage({ sourceId: by, targetId: id, amount: 1e7, damageType: 'true', isBasicAttack: false });

  it('inner → base tower → nexus become damageable in order; tower gold to the team; nexus ends the match', () => {
    const { w, events, run, npc } = mk();
    const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
    const a2 = w.addHero({ id: 'a2', team: 'blue', heroClass: 'fighter' });
    far(a);
    far(a2);
    run(1);
    expect(npc('red-bot-outer').invulnerable).toBe(false);
    expect(npc('red-bot-inner').invulnerable).toBe(true);
    expect(npc('red-base-nexus').invulnerable).toBe(true);
    expect(npc('red-nexus').invulnerable).toBe(true);

    kill(w, 'red-bot-inner');
    run(1);
    expect(npc('red-bot-inner').dead).toBe(false);
    expect(npc('red-bot-inner').hp).toBe(TOWER_STATS.inner.maxHp);

    kill(w, 'red-bot-outer');
    run(1);
    expect(npc('red-bot-outer').dead).toBe(true);
    const gold = ofType(events, 'gold').filter((e) => e.data.reason === 'tower');
    expect(gold.map((e) => e.data.heroId).sort()).toEqual(['a', 'a2']);
    expect(gold.every((e) => e.data.amount === TOWER_GOLD_TEAM)).toBe(true);
    expect(a.gold).toBeGreaterThanOrEqual(START_GOLD + TOWER_GOLD_TEAM);
    expect(ofType(events, 'announce').some((e) => e.data.kind === 'towerDestroyed' && e.data.targetId === 'red-bot-outer')).toBe(true);
    expect(w.obstacles).toHaveLength(5);
    run(1);
    expect(npc('red-bot-inner').invulnerable).toBe(false);
    expect(npc('red-base-nexus').invulnerable).toBe(true);

    kill(w, 'red-bot-inner');
    run(2);
    expect(npc('red-base-nexus').invulnerable).toBe(false);
    expect(npc('red-nexus').invulnerable).toBe(true);
    kill(w, 'red-nexus');
    run(1);
    expect(npc('red-nexus').dead).toBe(false);

    kill(w, 'red-base-nexus');
    run(2);
    expect(npc('red-nexus').invulnerable).toBe(false);
    kill(w, 'red-nexus');
    run(1);
    expect(w.phase).toBe('ended');
    expect(w.winner).toBe('blue');
    expect(ofType(events, 'gameOver')).toEqual([{ type: 'gameOver', data: { winner: 'blue', durationMs: expect.any(Number) } }]);
    const t = w.timeMs;
    run(5);
    expect(w.timeMs).toBe(t);
  });

  it('heroes can basic-attack towers; default skill filters skip structures', () => {
    const def = heroDef('aoe', { skills: { 1: skill(1, [{ kind: 'circle', radius: 300, at: 'caster', filter: { team: 'enemy' }, onHit: [{ type: 'damage', damageType: 'true', amount: { base: 100 } }] }]) } });
    const { w, events, run, npc } = mk({ aoe: def });
    const a = w.addHero({ id: 'a', team: 'blue', heroId: 'aoe' });
    tough(a);
    a.skillRanks = [1, 0, 0];
    put(a, OUTER.x - 100, OUTER.y);
    w.enqueueCast('a', { slot: 1, point: OUTER });
    run(2);
    expect(npc('red-bot-outer').hp).toBe(TOWER_STATS.outer.maxHp);
    w.enqueueAttack('a', { targetId: 'red-bot-outer' });
    run(40);
    expect(npc('red-bot-outer').hp).toBeLessThan(TOWER_STATS.outer.maxHp);
    expect(ofType(events, 'damage').some((e) => e.data.targetId === 'red-bot-outer' && e.data.source === 'basic')).toBe(true);
  });

  it('living towers block movement; destroyed ones do not', () => {
    const { w, run, npc } = mk();
    const a = w.addHero({ id: 'a', team: 'red', heroClass: 'fighter' }); // own tower: not shot
    put(a, OUTER.x - 150, OUTER.y);
    let seq = 0;
    const walkRight = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        w.enqueueInput('a', { seq: ++seq, move: { x: 1, y: 0 }, aim: { x: 0, y: 0 } });
        run(1);
        expect(Math.hypot(a.x - OUTER.x, a.y - OUTER.y)).toBeGreaterThanOrEqual(a.radius + TOWER_RADIUS - 1e-6);
      }
    };
    walkRight(20);
    expect(a.x).toBeLessThan(OUTER.x);
    npc('red-bot-outer').hp = 1;
    w.queueDamage({ sourceId: 'x', targetId: 'red-bot-outer', amount: 10, damageType: 'true', isBasicAttack: false });
    run(1);
    put(a, OUTER.x - 150, OUTER.y);
    for (let i = 0; i < 20; i++) {
      w.enqueueInput('a', { seq: ++seq, move: { x: 1, y: 0 }, aim: { x: 0, y: 0 } });
      run(1);
    }
    expect(a.x).toBeGreaterThan(OUTER.x + 50);
  });
});
