/*
 * T3.1 – performance budget: 6 heroes spamming skills (cooldowns reset every tick) with zones,
 * projectiles, dots and summons alive must stay well under 5 ms per tick.
 */
import { describe, expect, it } from 'vitest';
import { HEROES, RIFT_MAP, type HeroDef, type SkillSlot } from '@rift/shared';
import { World } from './World';
import { spawnWave } from './systems/minions';

const SUMMONER: HeroDef = {
  ...HEROES['pyra']!,
  id: 'perf_summoner',
  summons: [
    {
      id: 'imp',
      name: 'Imp',
      stats: { maxHp: 300, ad: 20, ap: 0, armor: 0, mr: 0, attackSpeed: 1, attackRange: 60, moveSpeed: 320, cdr: 0, lifesteal: 0 },
      collisionRadius: 14,
      basicAttack: { type: 'melee', windupMs: 100 },
      ai: 'attackNearest',
    },
  ],
  skills: [
    HEROES['pyra']!.skills[0],
    HEROES['pyra']!.skills[1],
    { ...HEROES['pyra']!.skills[2], actions: [...HEROES['pyra']!.skills[2].actions, { kind: 'self', effects: [{ type: 'summon', summonId: 'imp', count: 3, durationMs: 8000, at: 'caster' }] }] },
  ],
};

describe('performance', () => {
  it('6 heroes spamming every skill: average tick < 5 ms', () => {
    // no cast times: every cast lands immediately (worst case for zones / projectiles)
    const noCastTime = (d: HeroDef): HeroDef => ({ ...d, skills: d.skills.map((k) => ({ ...k, castTimeMs: 0 })) as unknown as HeroDef['skills'] });
    const defs: Record<string, HeroDef> = {};
    for (const d of [...Object.values(HEROES), SUMMONER]) defs[d.id] = noCastTime(d);
    const w = new World({ map: RIFT_MAP, seed: 7, heroDefs: defs });
    const ids = ['aldric', 'perf_summoner', 'elara', 'aldric', 'pyra', 'elara'];
    const heroes = ids.map((heroId, i) => w.addHero({ id: `h${i}`, team: i < 3 ? 'blue' : 'red', heroId }));
    // put everyone in one open spot of the real map, two lines facing each other
    const c = RIFT_MAP.bases.blue.fountain;
    const mid = { x: (c.x + RIFT_MAP.bases.red.fountain.x) / 2, y: (c.y + RIFT_MAP.bases.red.fountain.y) / 2 };
    heroes.forEach((h, i) => {
      w.devTeleport(h.id, { x: mid.x + (i < 3 ? -150 : 150), y: mid.y + ((i % 3) - 1) * 80 });
      w.setLevel(h, 8);
      h.skillRanks = [4, 4, 2];
      h.stats = { ...h.stats, maxHp: 1e7 }; // keep the fight going the whole run
      h.hp = 1e7;
    });
    const samples: number[] = [];
    let maxZones = 0;
    let maxSummons = 0;
    let damage = 0;
    for (let t = 0; t < 600; t++) {
      for (const h of heroes) {
        if (h.dead) continue;
        const foe = heroes.find((o) => o.team !== h.team && !o.dead);
        if (!foe) continue;
        h.cooldownEnds = [0, 0, 0];
        const slot = ((t + Number(h.id.slice(1))) % 3) + 1;
        w.enqueueCast(h.id, { slot: slot as SkillSlot, point: { x: foe.x, y: foe.y }, targetId: foe.id });
        if (t % 4 === 0) w.enqueueAttack(h.id, { targetId: foe.id });
      }
      w.step();
      damage += w.drainEvents().filter((e) => e.type === 'damage').length;
      maxZones = Math.max(maxZones, w.zones.size);
      maxSummons = Math.max(maxSummons, w.summons.size);
      samples.push(w.lastStepMs);
    }
    const warm = samples.slice(50);
    const avg = warm.reduce((a, b) => a + b, 0) / warm.length;
    const sorted = [...warm].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)]!;
    console.log(`[perf] avg ${avg.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms, max ${sorted[sorted.length - 1]!.toFixed(3)} ms`);
    console.log(`[perf] max zones ${maxZones}, max summons ${maxSummons}, damage events ${damage}`);
    expect(maxZones).toBeGreaterThan(0);
    expect(maxSummons).toBeGreaterThan(0);
    expect(avg).toBeLessThan(5);
    expect(p95).toBeLessThan(5);
  });
});

describe('performance – lane minions + hero bots (T5.1 / T6.1)', () => {
  it('6 bot heroes + ~40 minions + towers + jungle: average tick < 2 ms', () => {
    const w = new World({ map: RIFT_MAP, seed: 21, heroDefs: HEROES as Readonly<Record<string, HeroDef>> });
    const ids = Object.keys(HEROES).sort();
    for (let i = 0; i < 6; i++) {
      const h = w.addHero({ id: `bot_${i}`, team: i % 2 ? 'red' : 'blue', heroId: ids[Math.floor(i / 2) % ids.length]! });
      w.addBot(h.id);
    }
    // three extra waves right away (48 minions) on top of the regular ones
    for (let i = 0; i < 3; i++) spawnWave(w);
    const samples: number[] = [];
    const vision: number[] = [];
    let maxMinions = 0;
    let maxUnits = 0;
    for (let t = 0; t < 1600; t++) {
      w.step();
      w.drainEvents();
      let minions = 0;
      for (const n of w.npcs.values()) if (n.kind === 'minion') minions++;
      maxMinions = Math.max(maxMinions, minions);
      maxUnits = Math.max(maxUnits, w.npcs.size + w.heroes.size + w.summons.size);
      if (t >= 50 && minions >= 30) {
        samples.push(w.lastStepMs);
        vision.push(w.lastVisionMs);
      }
    }
    const avg = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
    const sorted = [...samples].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const vAvg = vision.reduce((a, b) => a + b, 0) / Math.max(1, vision.length);
    const vMax = Math.max(0, ...vision);
    console.log(`[perf minions] samples ${samples.length}, max minions ${maxMinions}, max units ${maxUnits}, avg ${avg.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms`);
    console.log(`[perf vision] avg ${(vAvg * 1000).toFixed(1)} µs, max ${(vMax * 1000).toFixed(1)} µs per tick (both teams)`);
    expect(maxMinions).toBeGreaterThanOrEqual(40);
    expect(samples.length).toBeGreaterThan(200);
    expect(avg).toBeLessThan(2);
    expect(vAvg).toBeLessThan(0.3); // vision (system 14) stays a small part of the tick
    expect(p95).toBeLessThan(5);
  });
});
