/*
 * T6.1 (bot part) – server-side hero bots: skill levelling, skill use read from SkillDef, retreat on
 * low HP, tower safety, and headless all-bot matches (no errors, towers fall when one side pushes).
 */
import { FOUNTAIN_HEAL_PCT_PER_SEC, HEROES, RIFT_MAP, TICK_MS, isWalkableAt, type HeroDef } from '@rift/shared';
import type { SimEvent } from '../types';
import { describe, expect, it } from 'vitest';
import { ofType } from '../fixtures/skillKit';
import { FOUNTAIN_RADIUS } from '@rift/shared';
import { BOT_RESUME_HP } from '../tuning';
import { World } from '../World';
import { skillPlan } from './heroBot';
import { project } from './nav';

const DEFS = HEROES as Readonly<Record<string, HeroDef>>;
const HERO_IDS = Object.keys(DEFS).sort();

function riftWorld(opts: { seed?: number; minions?: boolean | ('blue' | 'red')[]; camps?: boolean } = {}) {
  return new World({
    map: RIFT_MAP,
    seed: opts.seed ?? 11,
    heroDefs: DEFS,
    ...(opts.minions !== undefined ? { minions: opts.minions } : {}),
    ...(opts.camps === false ? { campDefs: {} } : {}),
  });
}

function run(w: World, ticks: number, events?: SimEvent[]): void {
  for (let i = 0; i < ticks; i++) {
    w.step();
    const e = w.drainEvents();
    if (events) events.push(...e);
  }
}

describe('skill plans (read from SkillDef, never from hero ids)', () => {
  it('classifies offensive, self and escape skills', () => {
    for (const def of Object.values(DEFS)) {
      for (const s of def.skills) {
        const p = skillPlan(s);
        expect(p.range).toBeGreaterThan(0);
        // a dash away from the aim is an escape, never used to engage
        if (s.actions.some((a) => a.kind === 'dash' && a.to === 'awayFromAim')) expect(p.mobility).toBe('away');
      }
    }
    const fireball = DEFS['pyra']!.skills[0];
    expect(skillPlan(fireball).offensive).toBe(true);
  });
});

describe('hero bot', () => {
  it('spends skill points: ult first when allowed, else the lower of 1 / 2', () => {
    const w = riftWorld({ minions: false, camps: false });
    const h = w.addHero({ id: 'b1', team: 'blue', heroId: HERO_IDS[0]! });
    w.addBot(h.id);
    run(w, 2);
    expect(h.skillRanks).toEqual([1, 0, 0]);
    w.setLevel(h, 4);
    run(w, 4);
    expect(h.skillRanks[2]).toBe(1);
    expect(h.skillRanks[0] + h.skillRanks[1] + h.skillRanks[2]).toBe(4);
    expect(Math.abs(h.skillRanks[0] - h.skillRanks[1])).toBeLessThanOrEqual(1);
    expect(h.skillPoints).toBe(0);
  });

  it('casts its skills at an enemy hero in range (through enqueueCast: cooldowns enforced)', () => {
    for (const heroId of HERO_IDS) {
      const w = riftWorld({ minions: false, camps: false });
      const bot = w.addHero({ id: 'bot', team: 'blue', heroId });
      const foe = w.addHero({ id: 'foe', team: 'red', heroClass: 'tank' });
      w.addBot(bot.id);
      w.setLevel(bot, 6);
      // meet in the middle of the top lane, far from towers
      const lane = w.bots.get('bot')!.path;
      const mid = lane.points[3]!;
      w.devTeleport('bot', { x: mid.x - 150, y: mid.y });
      w.devTeleport('foe', { x: mid.x + 100, y: mid.y });
      foe.stats = { ...foe.stats, maxHp: 1e6 };
      foe.hp = 1e6;
      const events: SimEvent[] = [];
      run(w, 200, events);
      const casts = ofType(events, 'castFx').filter((e) => e.data.casterId === 'bot' && e.data.slot > 0);
      expect(casts.length, heroId).toBeGreaterThan(0);
      const slots = new Set(casts.map((e) => e.data.slot));
      expect(slots.size, heroId).toBeGreaterThanOrEqual(2);
      expect(ofType(events, 'damage').some((e) => e.data.sourceId === 'bot' && e.data.targetId === 'foe'), heroId).toBe(true);
      expect(w.bots.get('bot')!.stats.casts).toBeGreaterThan(0);
    }
  });

  it('retreats to the fountain below 30% HP (recall when nobody is around), heals, then walks back to its lane', () => {
    const w = riftWorld({ minions: false, camps: false });
    const h = w.addHero({ id: 'b', team: 'blue', heroId: HERO_IDS[1]! });
    const bot = w.addBot(h.id);
    const lane = bot.path;
    const spot = lane.points[3]!;
    w.devTeleport('b', spot);
    run(w, 1);
    h.hp = h.stats.maxHp * 0.2;
    run(w, 1);
    expect(bot.mode).toBe('retreat');
    const f = RIFT_MAP.bases.blue.fountain;
    const d0 = Math.hypot(h.x - f.x, h.y - f.y);
    run(w, 40);
    // no enemy around: it recalls (B) instead of walking (M5)
    expect(h.recall).not.toBeNull();
    expect(Math.hypot(h.x - f.x, h.y - f.y)).toBeCloseTo(d0, 0);
    // reaches the fountain and heals
    let reached = false;
    for (let i = 0; i < 1200 && !reached; i++) {
      run(w, 1);
      reached = Math.hypot(h.x - f.x, h.y - f.y) <= FOUNTAIN_RADIUS;
    }
    expect(reached).toBe(true);
    const healTicks = Math.ceil((BOT_RESUME_HP / FOUNTAIN_HEAL_PCT_PER_SEC) * (1000 / TICK_MS)) + 40;
    run(w, healTicks);
    expect(bot.mode).toBe('lane');
    expect(h.hp / h.stats.maxHp).toBeGreaterThanOrEqual(BOT_RESUME_HP);
    run(w, 300);
    expect(project(lane, h.x, h.y).s).toBeGreaterThan(800);
  });

  it('never walks into an enemy tower range without allied minions tanking it', () => {
    const w = riftWorld({ minions: false, camps: false });
    const h = w.addHero({ id: 'b', team: 'blue', heroId: HERO_IDS[0]! });
    w.addBot(h.id);
    // start right outside the red outer tower of the bot's lane and let it think for a while
    const bot = w.bots.get('b')!;
    const towers = [...w.npcs.values()].filter((n) => n.structure && n.team === 'red' && n.structure.damage > 0);
    const events: SimEvent[] = [];
    run(w, 20 * 40, events);
    expect(ofType(events, 'damage').filter((e) => e.data.source === 'tower')).toHaveLength(0);
    for (const t of towers) expect(Math.hypot(h.x - t.x, h.y - t.y) - t.radius - h.radius).toBeGreaterThan(t.structure!.range);
    // with no wave it waits in front of its own outermost tower of the lane
    const own = [...w.npcs.values()].filter((n) => n.structure?.lane === bot.lane && n.team === 'blue' && n.structure.tier === 'outer')[0]!;
    expect(Math.hypot(h.x - own.x, h.y - own.y)).toBeLessThan(400);
  });
});

describe('headless all-bot matches', () => {
  it('3v3 bots for 5 minutes: no errors, everyone stays on walkable ground, levels and fights', () => {
    const w = riftWorld({ seed: 77 });
    for (let i = 0; i < 6; i++) {
      const h = w.addHero({ id: `bot_${i}`, team: i % 2 ? 'red' : 'blue', heroId: HERO_IDS[Math.floor(i / 2) % HERO_IDS.length]! });
      w.addBot(h.id);
    }
    const events: SimEvent[] = [];
    let steps = 0;
    let maxMinions = 0;
    for (let t = 0; t < (5 * 60_000) / TICK_MS; t++) {
      w.step();
      events.push(...w.drainEvents().filter((e) => e.type !== 'damage' && e.type !== 'heal'));
      steps++;
      if (t % 20 === 0) {
        for (const h of w.heroes.values()) {
          expect(isWalkableAt(RIFT_MAP, h.x, h.y)).toBe(true);
          expect(h.hp).toBeGreaterThanOrEqual(0);
          expect(h.hp).toBeLessThanOrEqual(h.stats.maxHp + 1e-6);
        }
        let minions = 0;
        for (const n of w.npcs.values()) if (n.kind === 'minion') minions++;
        maxMinions = Math.max(maxMinions, minions);
      }
    }
    expect(steps).toBe(6000);
    expect(maxMinions).toBeGreaterThanOrEqual(16);
    for (const h of w.heroes.values()) expect(h.level).toBeGreaterThan(1);
    for (const b of w.bots.values()) {
      expect(b.stats.levelUps).toBeGreaterThan(0);
      expect(b.stats.casts).toBeGreaterThan(0);
    }
    expect(ofType(events, 'death').some((e) => e.data.unitKind === 'minion')).toBe(true);
    // 3 heroes per team: one laner on each of the three lanes (no jungler yet)
    const lanes = (team: string) => new Set([...w.bots.values()].filter((b) => w.heroes.get(b.heroId)!.team === team).map((b) => b.lane));
    expect(lanes('blue')).toEqual(new Set(['top', 'mid', 'bot']));
    expect(lanes('red')).toEqual(new Set(['top', 'mid', 'bot']));
    for (const b of w.bots.values()) expect(b.role).toBe('lane');
  });

  it('Gorrum / Kage bots (3v3 of the two) play 2 minutes without errors and use every skill kind', () => {
    const w = riftWorld({ seed: 31 });
    const picks = ['gorrum', 'kage', 'kage', 'gorrum', 'gorrum', 'kage'];
    picks.forEach((heroId, i) => {
      const h = w.addHero({ id: `bot_${i}`, team: i % 2 ? 'red' : 'blue', heroId });
      w.addBot(h.id);
    });
    const slotsCast = new Map<string, Set<number>>();
    for (let t = 0; t < (2 * 60_000) / TICK_MS; t++) {
      w.step();
      w.drainEvents();
      for (const h of w.heroes.values()) {
        const set = slotsCast.get(h.def!.id) ?? new Set<number>();
        h.cooldownEnds.forEach((c, i) => c > 0 && set.add(i + 1));
        slotsCast.set(h.def!.id, set);
        if (t % 20 === 0) {
          expect(isWalkableAt(RIFT_MAP, h.x, h.y)).toBe(true);
          expect(h.hp).toBeLessThanOrEqual(h.stats.maxHp + 1e-6);
        }
      }
    }
    for (const b of w.bots.values()) expect(b.stats.casts).toBeGreaterThan(0);
    // skill 1 (projectile) and 2 (self) used by both heroes
    for (const id of ['gorrum', 'kage']) {
      expect(slotsCast.get(id)!.has(1)).toBe(true);
      expect(slotsCast.get(id)!.has(2)).toBe(true);
    }
    expect(skillPlan(DEFS['kage']!.skills[2]).offensive).toBe(true);
    expect(skillPlan(DEFS['kage']!.skills[2]).mobility).toBe('toward');
  });

  it('a side that wins its lanes destroys towers (3 bots vs an empty team, 10 minutes)', () => {
    const w = riftWorld({ seed: 5 });
    for (let i = 0; i < 3; i++) {
      const h = w.addHero({ id: `bot_${i}`, team: 'blue', heroId: HERO_IDS[i % HERO_IDS.length]! });
      w.addBot(h.id);
    }
    const events: SimEvent[] = [];
    for (let t = 0; t < (10 * 60_000) / TICK_MS && w.phase === 'playing'; t++) {
      w.step();
      events.push(...w.drainEvents().filter((e) => e.type === 'announce' || e.type === 'death'));
    }
    const destroyed = ofType(events, 'announce').filter((e) => e.data.kind === 'towerDestroyed');
    expect(destroyed.length).toBeGreaterThanOrEqual(2);
    expect(destroyed.every((e) => e.data.team === 'red')).toBe(true);
  });
});
