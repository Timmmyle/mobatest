/*
 * Bot team planner: no empty lane when humans play along, team fight calls, boss party.
 */
import { HEROES, RIFT_MAP, TICK_MS, type HeroDef, type LaneId, type Team } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import type { SimHero } from '../types';
import { World } from '../World';
import { makePath, pointAt } from './nav';
import { teamPlanners } from './team';

const IDS = Object.keys(HEROES).sort();
const sec = (s: number): number => Math.round((s * 1000) / TICK_MS);
const run = (w: World, ticks: number, each?: () => void): void => {
  for (let i = 0; i < ticks; i++) {
    each?.();
    w.step();
    w.drainEvents();
  }
};

/** Rift match without minions: `humans` players first (they join before the bots), bots fill up to 5. */
function match(humans: number, teams: readonly Team[] = ['blue']): World {
  const w = new World({ map: RIFT_MAP, seed: 5, heroDefs: HEROES as Readonly<Record<string, HeroDef>>, minions: false });
  for (const team of teams) {
    for (let i = 0; i < 5; i++) {
      const h = w.addHero({ id: `${team}${i}`, team, heroId: IDS[i]! });
      if (i >= humans) w.addBot(h.id);
    }
  }
  return w;
}
const jobs = (w: World, team: Team = 'blue'): string[] =>
  [...w.bots.values()].filter((b) => w.heroes.get(b.heroId)!.team === team).map((b) => b.job).sort();
/** Point in the middle of a lane, away from the base. */
function laneSpot(lane: LaneId, team: Team = 'blue'): { x: number; y: number } {
  const path = makePath(RIFT_MAP.lanes.find((l) => l.id === lane)!.waypoints[team]);
  return pointAt(path, path.length * 0.4);
}
const put = (h: SimHero, p: { x: number; y: number }): void => {
  h.x = p.x;
  h.y = p.y;
};

describe('bot lanes with humans in the team', () => {
  it('a human that has not chosen a lane leaves no lane empty', () => {
    for (const humans of [1, 2]) {
      const w = match(humans);
      run(w, 2);
      expect(jobs(w)).toEqual(expect.arrayContaining(['top', 'mid', 'bot']));
      if (humans === 1) expect(jobs(w)).toContain('jungle');
    }
  });

  it.each(['top', 'mid', 'bot'] as const)('human plays %s: bots take the other lanes and the jungle', (lane) => {
    const w = match(1);
    const me = w.heroes.get('blue0')!;
    run(w, sec(6), () => put(me, laneSpot(lane)));
    const all = [...jobs(w), lane];
    for (const j of ['top', 'mid', 'bot', 'jungle']) expect(all).toContain(j);
  });

  it('the human changes lane: a bot covers the old one', () => {
    const w = match(1);
    const me = w.heroes.get('blue0')!;
    run(w, sec(6), () => put(me, laneSpot('top')));
    expect(jobs(w)).not.toContain('top');
    run(w, sec(14), () => put(me, laneSpot('bot')));
    expect(jobs(w)).toEqual(expect.arrayContaining(['top', 'mid', 'jungle']));
  });

  it('dying or going home does not count as leaving the lane', () => {
    const w = match(1);
    const me = w.heroes.get('blue0')!;
    run(w, sec(6), () => put(me, laneSpot('top')));
    const before = jobs(w);
    run(w, sec(30), () => put(me, RIFT_MAP.bases.blue.fountain));
    expect(jobs(w)).toEqual(before);
  });
});

describe('team fights', () => {
  /** 2 v 2 at the centre of mid with everybody else far away; `hit` = they trade blows. */
  function fight(hit: boolean, junglerLevel = 4): World {
    const w = match(0, ['blue', 'red']);
    const c = { x: 40 * 48, y: 40 * 48 };
    const at: Record<string, { x: number; y: number }> = {
      blue1: { x: c.x - 150, y: c.y + 150 },
      blue2: { x: c.x - 200, y: c.y + 150 },
      red1: { x: c.x + 150, y: c.y - 150 },
      red2: { x: c.x + 200, y: c.y - 150 },
      blue3: { x: 1250, y: 2500 }, // own jungle, close by
    };
    run(w, 1);
    w.setLevel(w.heroes.get('blue3')!, junglerLevel);
    for (const [id, p] of Object.entries(at)) put(w.heroes.get(id)!, p);
    if (hit) {
      w.heroes.get('blue1')!.damagedBy.set('red1', w.timeMs);
      w.heroes.get('red2')!.damagedBy.set('blue2', w.timeMs);
    }
    w.updateVision();
    run(w, 11);
    return w;
  }

  it('a healthy bot nearby is called and walks to the fight', () => {
    const w = fight(true);
    const p = teamPlanners(w).blue;
    expect(p.stats.fights).toBe(1);
    expect(p.call?.members.has('blue3')).toBe(true);
    const h = w.heroes.get('blue3')!;
    const d0 = Math.hypot(h.x - p.call!.x, h.y - p.call!.y);
    const { x, y } = p.call!;
    run(w, sec(1.5));
    expect(Math.hypot(h.x - x, h.y - y)).toBeLessThan(d0 - 200);
  });

  it('a low level jungler keeps farming', () => {
    const w = fight(true, 1);
    expect(w.bots.get('blue3')!.role).toBe('jungle');
    expect(teamPlanners(w).blue.call?.members.has('blue3') ?? false).toBe(false);
  });

  it('nobody is called when heroes only stand near each other', () => {
    const w = match(0, ['blue', 'red']);
    run(w, 11);
    expect(teamPlanners(w).blue.call).toBeNull();
    expect(teamPlanners(w).red.call).toBeNull();
  });
});

describe('boss party', () => {
  it('strong bots meet at the boss and kill it together', () => {
    const w = match(0);
    const camp = w.camps.find((c) => c.def.kind === 'boss')!;
    for (const h of w.heroes.values()) w.setLevel(h, 9);
    camp.spawnAt = w.timeMs;
    let max = 0;
    let dead = false;
    let seen = false;
    for (let i = 0; i < sec(100) && !dead; i++) {
      run(w, 1);
      if (camp.alive.length) seen = true;
      else if (seen) dead = true;
      const near = [...w.heroes.values()].filter((h) => !h.dead && Math.hypot(h.x - camp.x, h.y - camp.y) < 700).length;
      max = Math.max(max, near);
    }
    expect(seen).toBe(true);
    expect(max).toBeGreaterThanOrEqual(3);
    expect(dead).toBe(true);
  });

  it('weak bots leave the boss alone', () => {
    const w = match(0);
    w.camps.find((c) => c.def.kind === 'boss')!.spawnAt = w.timeMs;
    run(w, sec(5));
    expect(teamPlanners(w).blue.stats.bossCalls).toBe(0);
  });
});
