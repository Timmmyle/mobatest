import {
  BOSS_XP_TEAM,
  JUNGLE_CAMPS,
  JUNGLE_LEASH_RANGE,
  RIFT_MAP,
  START_GOLD,
  type JungleCampDef,
  type MapDef,
  type MonsterDef,
  type Stats,
} from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { ofType, put, tough } from '../fixtures/skillKit';
import { TEST_MAP, tileCenter } from '../fixtures/testMap';
import type { SimEvent, SimHero, SimNpc } from '../types';
import { World } from '../World';

const stats = (maxHp: number, ad: number): Stats => ({
  maxHp, ad, ap: 0, armor: 0, mr: 0, attackSpeed: 1, attackRange: 100, moveSpeed: 300, cdr: 0, lifesteal: 0,
});
const monster = (id: string, maxHp: number, xp = 50, gold = 40): MonsterDef => ({
  id, name: id, stats: stats(maxHp, 10), collisionRadius: 20, spriteSize: 32, basicAttack: { type: 'melee', windupMs: 100 }, xp, gold,
});

/** Test camp templates (fixture data, not game content). */
const DEFS: Record<string, JungleCampDef> = {
  pack: { id: 'pack', kind: 'normal', name: 'pack', monsters: [monster('big', 2000), monster('small', 1000, 30, 25)], firstSpawnMs: 1000, respawnMs: 5000 },
  blue: {
    id: 'blue', kind: 'blueBuff', name: 'blue', monsters: [monster('golem', 500, 100, 80)], firstSpawnMs: 0, respawnMs: 120000,
    reward: JUNGLE_CAMPS.blueBuff!.reward!,
  },
  red: {
    id: 'red', kind: 'redBuff', name: 'red', monsters: [monster('lizard', 500, 100, 80)], firstSpawnMs: 0, respawnMs: 120000,
    reward: JUNGLE_CAMPS.redBuff!.reward!,
  },
  boss: { id: 'boss', kind: 'boss', name: 'boss', monsters: [monster('rift', 500, 0, 0)], firstSpawnMs: 0, respawnMs: 240000, reward: JUNGLE_CAMPS.boss!.reward! },
};

const CAMP = tileCenter(8, 14);

function mk(campDefId: string) {
  const map: MapDef = { ...TEST_MAP, id: 'test-jungle', camps: [{ id: 'c1', campDefId, pos: CAMP }] };
  const w = new World({ map, seed: 2, campDefs: DEFS });
  const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
  const a2 = w.addHero({ id: 'a2', team: 'blue', heroClass: 'fighter' });
  const r = w.addHero({ id: 'r', team: 'red', heroClass: 'fighter' });
  tough(a);
  put(a2, tileCenter(2, 2).x, tileCenter(2, 2).y);
  put(r, tileCenter(27, 2).x, tileCenter(27, 2).y);
  const events: SimEvent[] = [];
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      w.step();
      events.push(...w.drainEvents());
    }
  };
  const monsters = () => [...w.npcs.values()].filter((n) => n.monster) as SimNpc[];
  return { w, a, a2, r, events, run, monsters };
}

const finish = (w: World, m: SimNpc, by: SimHero) =>
  w.queueDamage({ sourceId: by.id, targetId: m.id, amount: 1e7, damageType: 'true', isBasicAttack: false });

describe('jungle camps', () => {
  it('spawns at firstSpawnMs as neutral monsters; idle until hit', () => {
    const { w, a, run, monsters, events } = mk('pack');
    put(a, CAMP.x - 150, CAMP.y);
    run(19);
    expect(monsters()).toHaveLength(0);
    run(2);
    const ms = monsters();
    expect(ms.map((m) => m.defId)).toEqual(['big', 'small']);
    expect(ms.every((m) => m.team === 'neutral' && m.kind === 'monster')).toBe(true);
    run(40);
    expect(ofType(events, 'damage').filter((e) => e.data.source === 'monster')).toHaveLength(0);
    void w;
  });

  it('a hit makes the whole camp fight back; leaving the leash resets: invulnerable walk home, full HP', () => {
    const { w, a, run, monsters, events } = mk('pack');
    run(21);
    const [big, small] = monsters() as [SimNpc, SimNpc];
    put(a, CAMP.x - 120, CAMP.y);
    w.enqueueAttack('a', { targetId: small.id });
    run(30);
    expect(big.targetId).toBe('a');
    expect(small.targetId).toBe('a');
    const fromBig = ofType(events, 'damage').filter((e) => e.data.source === 'monster' && e.data.sourceId === big.id);
    expect(fromBig.length).toBeGreaterThan(0);
    expect(small.hp).toBeLessThan(small.stats.maxHp);

    // run far away (teleport beyond the leash): they chase until the leash, then reset
    w.enqueueStopAttack('a');
    put(a, CAMP.x + JUNGLE_LEASH_RANGE + 600, CAMP.y);
    let reset = false;
    for (let i = 0; i < 100 && !reset; i++) {
      run(1);
      reset = small.monster!.returning;
    }
    expect(reset).toBe(true);
    expect(big.monster!.returning).toBe(true);
    expect(small.invulnerable).toBe(true);
    const hp = small.hp;
    w.queueDamage({ sourceId: 'a', targetId: small.id, amount: 100, damageType: 'true', isBasicAttack: false });
    run(1);
    expect(small.hp).toBe(hp);
    run(100);
    expect(small.monster!.returning).toBe(false);
    expect(small.invulnerable).toBe(false);
    expect(small.hp).toBe(small.stats.maxHp);
    expect(Math.hypot(small.x - small.monster!.homeX, small.y - small.monster!.homeY)).toBeLessThan(1);
  });

  it('killer gets XP and gold; camp respawns respawnMs after it was cleared', () => {
    const { w, a, run, monsters, events } = mk('pack');
    run(21);
    const [big, small] = monsters() as [SimNpc, SimNpc];
    finish(w, big, a);
    run(1);
    expect(a.xp).toBe(50);
    expect(ofType(events, 'gold').filter((e) => e.data.reason === 'monster').map((e) => e.data.amount)).toEqual([40]);
    expect(w.npcs.has(big.id)).toBe(false);
    finish(w, small, a);
    run(1);
    expect(a.xp).toBe(80);
    expect(a.gold).toBeGreaterThanOrEqual(START_GOLD + 65);
    const clearedAt = w.timeMs;
    run(Math.floor(5000 / 50) - 2);
    expect(monsters()).toHaveLength(0);
    run(3);
    expect(monsters()).toHaveLength(2);
    expect(w.timeMs - clearedAt).toBeGreaterThanOrEqual(5000);
  });

  it('blue buff: killer gets −20% cooldown (statMods) for 90s, shown as a timed buff', () => {
    const { w, a, run, monsters } = mk('blue');
    run(1);
    finish(w, monsters()[0]!, a);
    run(2);
    expect(a.timedPassives.map((t) => t.buffId)).toEqual(['blue']);
    expect(a.stats.cdr).toBeCloseTo(0.2, 9);
    run(90000 / 50);
    expect(a.timedPassives).toHaveLength(0);
    expect(a.stats.cdr).toBe(0);
  });

  it('red buff: basic hits burn and slow; buff lost on death', () => {
    const { w, a, r, run, monsters, events } = mk('red');
    run(1);
    finish(w, monsters()[0]!, a);
    run(1);
    expect(ofType(events, 'announce').some((e) => e.data.kind === 'buffTaken' && e.data.actorId === 'a')).toBe(true);
    tough(r);
    put(a, 600, 400);
    put(r, 680, 400);
    w.enqueueAttack('a', { targetId: 'r' });
    run(20);
    expect(r.statuses.some((s) => s.type === 'slow')).toBe(true);
    expect(r.dots.some((d) => d.key === 'buff_red_burn')).toBe(true);
    a.hp = 1;
    w.queueDamage({ sourceId: 'r', targetId: 'a', amount: 1e7, damageType: 'true', isBasicAttack: false });
    run(1);
    expect(a.dead).toBe(true);
    expect(a.timedPassives).toHaveLength(0);
    expect(a.hooks.some((h) => h.sourceId === 'buff_red')).toBe(false);
  });

  it('boss: kind boss, whole killing team gets BOSS_XP_TEAM', () => {
    const { w, a, a2, r, run, monsters, events } = mk('boss');
    run(1);
    const boss = monsters()[0]!;
    expect(boss.kind).toBe('boss');
    expect(ofType(events, 'announce').some((e) => e.data.kind === 'bossSpawned')).toBe(true);
    finish(w, boss, a);
    run(1);
    expect(a.xp).toBe(BOSS_XP_TEAM);
    expect(a2.xp).toBe(BOSS_XP_TEAM);
    expect(r.xp).toBe(0);
    expect(ofType(events, 'announce').some((e) => e.data.kind === 'bossKilled' && e.data.team === 'blue')).toBe(true);
  });

  it('RIFT_MAP camps resolve against JUNGLE_CAMPS', () => {
    const w = new World({ map: RIFT_MAP });
    expect(w.camps).toHaveLength(RIFT_MAP.camps.length);
    expect(w.camps.find((c) => c.def.kind === 'boss')?.spawnAt).toBe(JUNGLE_CAMPS.boss!.firstSpawnMs);
  });
});
