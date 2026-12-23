/*
 * Team planner for hero bots: one per team, runs once per BOT_TEAM_THINK_MS before the bots think.
 *
 * Lanes: every map lane needs a hero. The planner watches which lane each human ally really plays
 * (position over time, not spawn index) and gives the bots the rest: lanes without a human first, then
 * the jungle (when no human jungles), then extra laners. A human whose lane is unknown yet, or who left
 * it for a while, does not count, so a lane is never left empty on the hope that a human goes there.
 * Bots keep their job when it is still needed. Bots created with an explicit lane / role keep it.
 *
 * Calls: at most one per team, bots that joined it leave lane / camp until it ends.
 *  - fight: several allies and enemies trade blows in one place → healthy, free bots in range join, up to
 *    BOT_FIGHT_EXTRA more than the enemies seen there. Not called when it would stay badly outnumbered or
 *    under an enemy tower;
 *  - boss: the boss is up and enough strong bots are free → they meet next to it, then kill it together.
 *    The other team may do the same, or join once it sees the fight.
 * Only knowledge the team has (vision) is used about enemies.
 */
import type { LaneId, Team, Vec2 } from '@rift/shared';
import {
  BOT_BOSS_CALL_COOLDOWN_MS,
  BOT_BOSS_GATHER_MS,
  BOT_BOSS_GATHER_RADIUS,
  BOT_BOSS_MAX_LOSS,
  BOT_BOSS_MAX_MS,
  BOT_BOSS_MIN_HP,
  BOT_BOSS_MIN_LEVEL,
  BOT_BOSS_PARTY,
  BOT_FIGHT_COOLDOWN_MS,
  BOT_FIGHT_EXTRA,
  BOT_FIGHT_HIT_MS,
  BOT_FIGHT_JOIN_HP,
  BOT_FIGHT_JUNGLER_LEVEL,
  BOT_FIGHT_JOIN_RANGE,
  BOT_FIGHT_MAX_MS,
  BOT_FIGHT_MIN_HEROES,
  BOT_FIGHT_QUIET_MS,
  BOT_FIGHT_RADIUS,
  BOT_HUMAN_JUNGLE_MS,
  BOT_HUMAN_LANE_DIST,
  BOT_HUMAN_LANE_MS,
  BOT_HUMAN_SWITCH_MS,
  BOT_TEAM_THINK_MS,
} from '../tuning';
import type { SimCamp, SimHero } from '../types';
import { isTargetableBy } from '../units';
import type { World } from '../World';
import { campMonsters, campResetting, partyDamageEstimate } from './camps';
import type { HeroBot } from './heroBot';
import { makePath, project, type NavPath } from './nav';

/** A job: a lane, or 'jungle'. */
export type Job = LaneId | 'jungle';

export interface TeamCall {
  kind: 'fight' | 'boss';
  /** Where to go. Follows the fight; fixed for the boss. */
  x: number;
  y: number;
  members: Set<string>;
  startedAt: number;
  /** Fight: last time heroes traded blows there. */
  hotAt: number;
  /** Boss: the camp, and whether the party started hitting it. */
  camp?: SimCamp;
  attacking: boolean;
}

interface HumanTrack {
  job: Job | null;
  /** Job it looks like right now, and since when. */
  seen: Job | null;
  since: number;
}

interface Fight extends Vec2 {
  allies: SimHero[];
  enemies: SimHero[];
}

export class TeamPlanner {
  call: TeamCall | null = null;
  readonly stats = { fights: 0, joins: 0, bossCalls: 0, bossStarts: 0 };
  private readonly humans = new Map<string, HumanTrack>();
  private readonly paths: { id: LaneId; path: NavPath }[];
  private nextAt = 0;
  private nextFightAt = 0;
  private nextBossAt = 0;
  private botKey = '';

  constructor(private readonly world: World, readonly team: Team) {
    const base = world.map.bases[team];
    this.paths = world.map.lanes.map((l) => ({ id: l.id, path: makePath([base.fountain, ...l.waypoints[team]]) }));
  }

  update(): void {
    const now = this.world.timeMs;
    const bots = this.bots();
    const key = bots.map((b) => b.heroId).join();
    if (key === this.botKey && now < this.nextAt) return;
    this.botKey = key;
    this.nextAt = now + BOT_TEAM_THINK_MS;
    if (bots.length === 0) {
      this.call = null;
      return;
    }
    this.trackHumans(now);
    this.assignJobs(bots);
    this.updateCall(bots, now);
  }

  /** The call this bot joined, if any. */
  callFor(heroId: string): TeamCall | null {
    return this.call?.members.has(heroId) ? this.call : null;
  }

  private bots(): HeroBot[] {
    const out: HeroBot[] = [];
    for (const b of this.world.bots.values()) if (this.world.heroes.get(b.heroId)?.team === this.team) out.push(b);
    return out;
  }

  // ── lanes ──

  private trackHumans(now: number): void {
    for (const id of this.humans.keys()) if (!this.world.heroes.has(id) || this.world.bots.has(id)) this.humans.delete(id);
    for (const h of this.world.heroes.values()) {
      if (h.team !== this.team || this.world.bots.has(h.id)) continue;
      let t = this.humans.get(h.id);
      if (!t) this.humans.set(h.id, (t = { job: null, seen: null, since: now }));
      const at = h.dead ? null : this.jobAt(h);
      if (at === null) {
        t.since += BOT_TEAM_THINK_MS; // home or dead: the clock stands still
        continue;
      }
      if (at !== t.seen) {
        t.seen = at;
        t.since = now;
      }
      if (at === t.job) continue;
      const need = at === 'jungle' ? BOT_HUMAN_JUNGLE_MS : t.job === null ? BOT_HUMAN_LANE_MS : BOT_HUMAN_SWITCH_MS;
      if (now - t.since >= need) t.job = at;
    }
  }

  /** Lane (or jungle) a position belongs to; null near the own base, where all lanes meet. */
  private jobAt(p: Vec2): Job | null {
    let best: LaneId | null = null;
    let bestD = Infinity;
    let near = 0;
    for (const l of this.paths) {
      const d = project(l.path, p.x, p.y).dist;
      if (d <= BOT_HUMAN_LANE_DIST) near++;
      if (d < bestD) {
        bestD = d;
        best = l.id;
      }
    }
    if (near > 1) return null;
    return near === 1 ? best : 'jungle';
  }

  private assignJobs(bots: readonly HeroBot[]): void {
    const lanes = this.paths.map((l) => l.id);
    if (lanes.length === 0) return;
    const count = new Map<Job, number>();
    const add = (j: Job): void => void count.set(j, (count.get(j) ?? 0) + 1);
    for (const t of this.humans.values()) if (t.job) add(t.job);
    const free = bots.filter((b) => !b.fixedJob);
    for (const b of bots) if (b.fixedJob) add(b.job);
    // jobs for the free bots, most needed first
    const jobs: Job[] = [];
    const take = (j: Job): void => {
      jobs.push(j);
      add(j);
    };
    for (const id of lanes) if (jobs.length < free.length && !count.get(id)) take(id);
    if (jobs.length < free.length && !count.get('jungle') && this.world.camps.some((c) => c.def.kind !== 'boss')) take('jungle');
    while (jobs.length < free.length) {
      let pick = lanes[lanes.length - 1]!;
      for (let i = lanes.length - 1; i >= 0; i--) if ((count.get(lanes[i]!) ?? 0) < (count.get(pick) ?? 0)) pick = lanes[i]!;
      take(pick);
    }
    // keep a job that is still needed; the others fill the holes in spawn order
    const open = [...jobs];
    const idle: HeroBot[] = [];
    for (const b of free) {
      const i = open.indexOf(b.job);
      if (i >= 0) open.splice(i, 1);
      else idle.push(b);
    }
    const index = (b: HeroBot): number => this.world.heroes.get(b.heroId)!.spawnIndex;
    idle.sort((a, b) => index(a) - index(b)).forEach((b, i) => b.setJob(open[i]!));
  }

  // ── calls ──

  private updateCall(bots: readonly HeroBot[], now: number): void {
    const fights = this.findFights(now);
    const call = this.call;
    if (call) {
      for (const id of call.members) {
        const h = this.world.heroes.get(id);
        const b = this.world.bots.get(id);
        if (!h || h.dead || !b || b.mode === 'retreat') call.members.delete(id);
      }
      if (call.kind === 'boss') this.updateBoss(call, fights, bots, now);
      else this.updateFight(call, fights, bots, now);
      if (this.call) return;
    }
    // a fight may be called while no boss party is out (the party answers enemies at the boss by itself)
    if (now >= this.nextFightAt) {
      const f = fights.filter((x) => this.worthJoining(x)).sort((a, b) => b.allies.length + b.enemies.length - a.allies.length - a.enemies.length)[0];
      if (f) {
        const c: TeamCall = { kind: 'fight', x: f.x, y: f.y, members: new Set(), startedAt: now, hotAt: now, attacking: false };
        if (this.recruit(c, f, bots)) {
          this.call = c;
          this.stats.fights++;
          return;
        }
      }
    }
    if (now >= this.nextBossAt) this.callBoss(bots, now);
  }

  private end(cooldown: 'fight' | 'boss', now: number): void {
    this.call = null;
    if (cooldown === 'fight') this.nextFightAt = now + BOT_FIGHT_COOLDOWN_MS;
    else this.nextBossAt = now + BOT_BOSS_CALL_COOLDOWN_MS;
  }

  /** Groups of heroes trading blows: allies and the visible enemies they hit / were hit by recently. */
  private findFights(now: number): Fight[] {
    const allies: SimHero[] = [];
    const enemies: SimHero[] = [];
    for (const h of this.world.heroes.values()) {
      if (h.dead) continue;
      if (h.team === this.team) allies.push(h);
      else if (isTargetableBy(this.team, h) && this.world.vision.canSeeUnit(this.team, h)) enemies.push(h);
    }
    const recent = (a: SimHero, b: SimHero): boolean => now - (a.damagedBy.get(b.id) ?? -1e9) <= BOT_FIGHT_HIT_MS;
    const out: Fight[] = [];
    for (const a of allies) {
      for (const e of enemies) {
        if (Math.hypot(a.x - e.x, a.y - e.y) > BOT_FIGHT_RADIUS || !(recent(a, e) || recent(e, a))) continue;
        const x = (a.x + e.x) / 2;
        const y = (a.y + e.y) / 2;
        if (out.some((f) => Math.hypot(f.x - x, f.y - y) <= BOT_FIGHT_RADIUS)) continue;
        const near = (h: SimHero): boolean => Math.hypot(h.x - x, h.y - y) <= BOT_FIGHT_RADIUS;
        out.push({ x, y, allies: allies.filter(near), enemies: enemies.filter(near) });
      }
    }
    return out;
  }

  private worthJoining(f: Fight): boolean {
    return f.allies.length + f.enemies.length >= BOT_FIGHT_MIN_HEROES && !this.underEnemyTower(f);
  }

  private underEnemyTower(p: Vec2): boolean {
    for (const n of this.world.npcs.values()) {
      if (!n.structure || n.dead || n.team === this.team || n.structure.damage <= 0) continue;
      if (Math.hypot(n.x - p.x, n.y - p.y) <= n.structure.range + n.radius) return true;
    }
    return false;
  }

  /** Straight way from `a` to `b` runs through the range of an enemy tower. */
  private towerOnWay(a: Vec2, b: Vec2): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 200));
    for (let i = 1; i <= n; i++) if (this.underEnemyTower({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n })) return true;
    return false;
  }

  /** Healthy bots not busy with an enemy hero, nearest first. */
  private freeBots(bots: readonly HeroBot[], at: Vec2, range: number, minHp: number, now: number): SimHero[] {
    const out: { h: SimHero; d: number }[] = [];
    for (const b of bots) {
      const h = this.world.heroes.get(b.heroId)!;
      if (h.dead || b.mode === 'retreat' || h.recall || h.hp < h.stats.maxHp * minHp) continue;
      const d = Math.hypot(h.x - at.x, h.y - at.y);
      if (d > range) continue;
      if (d > BOT_FIGHT_RADIUS) {
        if ([...h.damagedBy.values()].some((t) => now - t <= BOT_FIGHT_HIT_MS)) continue;
        if (this.towerOnWay(h, at)) continue;
      }
      out.push({ h, d });
    }
    return out.sort((a, b) => a.d - b.d).map((o) => o.h);
  }

  /** Adds the bots already there and enough free ones; false = nobody to send or a lost cause. */
  private recruit(call: TeamCall, f: Fight, bots: readonly HeroBot[]): boolean {
    const there = new Set(f.allies.map((h) => h.id));
    const coming = [...call.members].filter((id) => !there.has(id)).length;
    let room = f.enemies.length + BOT_FIGHT_EXTRA - there.size - coming;
    const helpers: SimHero[] = [];
    for (const h of this.freeBots(bots, f, BOT_FIGHT_JOIN_RANGE, BOT_FIGHT_JOIN_HP, this.world.timeMs)) {
      if (there.has(h.id) || call.members.has(h.id)) continue;
      const bot = this.world.bots.get(h.id)!;
      if (bot.farming || (bot.role === 'jungle' && h.level < BOT_FIGHT_JUNGLER_LEVEL)) continue;
      if (room-- <= 0) break;
      helpers.push(h);
    }
    if (there.size + coming + helpers.length < f.enemies.length) return false; // would stay outnumbered
    if (call.members.size === 0 && helpers.length === 0) return false;
    for (const h of f.allies) if (this.world.bots.has(h.id) && this.world.bots.get(h.id)!.mode !== 'retreat') call.members.add(h.id);
    for (const h of helpers) call.members.add(h.id);
    this.stats.joins += helpers.length;
    return true;
  }

  private updateFight(call: TeamCall, fights: readonly Fight[], bots: readonly HeroBot[], now: number): void {
    const f = fights.filter((x) => Math.hypot(x.x - call.x, x.y - call.y) <= BOT_FIGHT_RADIUS * 1.5).sort((a, b) => Math.hypot(a.x - call.x, a.y - call.y) - Math.hypot(b.x - call.x, b.y - call.y))[0];
    if (f) {
      if (this.underEnemyTower(f)) return this.end('fight', now); // chased to their tower: let go
      call.x = f.x;
      call.y = f.y;
      call.hotAt = now;
      this.recruit(call, f, bots); // the enemy got help too: send more
    }
    if (call.members.size === 0 || now - call.hotAt > BOT_FIGHT_QUIET_MS || now - call.startedAt > BOT_FIGHT_MAX_MS) this.end('fight', now);
  }

  private callBoss(bots: readonly HeroBot[], now: number): void {
    const camp = this.world.camps.find((c) => c.def.kind === 'boss' && c.alive.length > 0 && !campResetting(this.world, c));
    if (!camp || this.underEnemyTower(camp)) return;
    const party = this.freeBots(bots, camp, Infinity, BOT_BOSS_MIN_HP, now)
      .filter((h) => h.level >= BOT_BOSS_MIN_LEVEL)
      .slice(0, BOT_BOSS_PARTY.max);
    if (party.length < BOT_BOSS_PARTY.min || !this.canKill(camp, party)) return;
    this.call = { kind: 'boss', x: camp.x, y: camp.y, camp, members: new Set(party.map((h) => h.id)), startedAt: now, hotAt: now, attacking: false };
    this.stats.bossCalls++;
  }

  private canKill(camp: SimCamp, party: readonly SimHero[]): boolean {
    let hp = 0;
    for (const h of party) hp += h.hp;
    return partyDamageEstimate(party, campMonsters(this.world, camp)) <= hp * BOT_BOSS_MAX_LOSS;
  }

  private updateBoss(call: TeamCall, fights: readonly Fight[], bots: readonly HeroBot[], now: number): void {
    const camp = call.camp!;
    if (camp.alive.length === 0) return this.end('boss', now);
    const here: SimHero[] = [];
    for (const h of this.world.heroes.values()) {
      if (h.team === this.team && !h.dead && Math.hypot(h.x - camp.x, h.y - camp.y) <= BOT_BOSS_GATHER_RADIUS) here.push(h); // humans count too
    }
    const age = now - call.startedAt;
    if (!call.attacking) {
      if (here.length >= BOT_BOSS_PARTY.min && (here.length >= call.members.size || age > BOT_BOSS_GATHER_MS / 2) && this.canKill(camp, here)) {
        call.attacking = true;
        this.stats.bossStarts++;
      } else if (call.members.size < BOT_BOSS_PARTY.min || age > BOT_BOSS_GATHER_MS) this.end('boss', now);
      return;
    }
    const contested = fights.find((f) => Math.hypot(f.x - camp.x, f.y - camp.y) <= BOT_FIGHT_RADIUS);
    // the other team came: call the rest, leave when even that is not enough
    if (contested && !this.recruit(call, contested, bots) && contested.enemies.length > contested.allies.length + 1) return this.end('boss', now);
    if (call.members.size === 0 || age > BOT_BOSS_MAX_MS || (!contested && !this.canKill(camp, here))) this.end('boss', now);
  }
}

const planners = new WeakMap<World, Record<Team, TeamPlanner>>();

/** The planners of a match (created on first use). */
export function teamPlanners(world: World): Record<Team, TeamPlanner> {
  let p = planners.get(world);
  if (!p) planners.set(world, (p = { blue: new TeamPlanner(world, 'blue'), red: new TeamPlanner(world, 'red') }));
  return p;
}
