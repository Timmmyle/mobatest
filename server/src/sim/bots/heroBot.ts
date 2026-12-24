/*
 * Server-side hero bot (T6.1, reduced). A bot is a normal SimHero whose commands come from this
 * brain instead of a client: every tick (step 0, before the input system) it calls the same
 * World.enqueueInput / enqueueAttack / enqueueStopAttack / enqueueCast / enqueueLevelSkill a player's
 * messages go through, so speed, range, cooldown and level rules are enforced by the sim as usual.
 *
 * Behaviour:
 *  - role by team spawn index (botRole): one laner per map lane first (top, mid, bot on the rift), then
 *    one jungler (when the map has camps), then extra laners from the last lane backwards
 *    (rift, 5 heroes: 0 top, 1 mid, 2 bot, 3 jungle, 4 bot). BotOptions.lane / role override it;
 *  - navigation: progress along [fountain, ...lane waypoints] (bots/nav.ts) gives the point to walk to;
 *    the walk itself goes straight when the line is clear, else along a grid path (bots/pathfind.ts:
 *    A* on the collision grid + structures, string pulled). Stuck → side-step and re-plan;
 *  - follows the allied minion front of its lane (a bit behind it), or waits at its own outermost
 *    lane tower when there is no wave;
 *  - never stands inside an enemy tower's range unless that tower is shooting an allied minion /
 *    summon and allied minions in range have HP for BOT_TOWER_TANK_SHOTS more shots; flees for a
 *    moment when a tower targets it;
 *  - attacks (held `attack`, re-sent every BOT_ATTACK_RESEND_MS): enemy hero that hit it / is close /
 *    is low, else a safe damageable structure in reach, else the weakest minion in reach, else a
 *    farther safe structure, else (HP ≥ 60%) any enemy hero in reach;
 *  - skills read from SkillDef only: targeting, castRange, shape filters (offensive = some filter on
 *    enemies), mobility (dash / blink toward or away from the aim). Offensive skills at enemy heroes in
 *    range (non-ult also at a big enough minion group), self/ally skills while fighting a hero,
 *    mobility-away skills to escape. A reaction delay (seeded RNG) separates casts;
 *  - levels skills when it has points: ult when allowed, else the lower of 1 / 2 (1 on ties);
 *  - HP < BOT_RETREAT_HP → retreat: recalls (B) when no enemy hero is within BOT_RECALL_SAFE_RADIUS and
 *    it was not hit for BOT_RECALL_QUIET_MS (walks away if one shows up while channeling), otherwise
 *    walks back to the fountain; heals to BOT_RESUME_HP, returns to lane;
 *  - shopping (in the shop zone or while dead, every BOT_SHOP_INTERVAL_MS): items suited to its class
 *    (ITEM_CLASSES), boots (items with moveSpeed) first, then the cheapest; never two of the same item;
 *    with full slots it sells its cheapest non-boots item for one costing ≥ BOT_UPGRADE_RATIO × as much;
 *  - jungle (bots/camps.ts): a camp is taken when it is up and settled (not walking home after a leash
 *    reset), no enemy hero is near it, it is outside enemy tower range, and the estimated damage of a
 *    solo clear leaves BOT_CAMP_HP_RESERVE HP. The bot kills the weakest monster first, uses basic
 *    skills on monsters, still answers enemy heroes that threaten it, and drops the camp (ignored for
 *    BOT_CAMP_AVOID_MS) as soon as the camp resets. Jungler: own-side camps (nearest first), enemy-side
 *    ones from BOT_INVADE_LEVEL, the boss only from BOT_BOSS_LEVEL with BOT_BOSS_ALLIES allies near it;
 *    waits at a camp respawning within BOT_JUNGLE_WAIT_MS, chases low enemy heroes near it (gank),
 *    otherwise plays the nearest lane; low HP with only too-strong camps up → recall. Laner: takes an
 *    own-side camp within BOT_LANER_CAMP_RANGE when its lane has no allied wave, HP is fine and the
 *    camp is not a buff of a team that has a jungler bot, then walks back to lane.
 *  - vision: bots only target, chase, cast at and fear what their team sees (World vision: fog, bush,
 *    stealth). Memory: an enemy hero the team SAW vanish into a bush (visible on the previous tick, last
 *    seen ≤ ~1.5 tiles from a bush, within BOT_BUSH_CHECK_RANGE) is remembered for BOT_BUSH_MEMORY_MS;
 *    a healthy bot (HP ≥ BOT_BUSH_CHECK_HP, not farming a camp, spot outside dangerous towers, no visible
 *    hero to answer) walks into that bush, which reveals the hero by the bush rules. An enemy that
 *    entered a bush unseen stays unknown.
 *  - team play (bots/team.ts): the planner gives each bot its lane / jungle job (lanes the humans of the
 *    team do not play first) and calls bots to team fights and to the boss.
 * Every random choice uses the bot's own Rng seeded from the match seed + hero id.
 */
import {
  ITEM_CLASSES,
  ITEMS,
  canLevelSkill,
  type ItemDef,
  type LaneId,
  type SkillAction,
  type SkillDef,
  type SkillSlot,
  type Vec2,
  FOUNTAIN_RADIUS,
  TICK_MS,
} from '@rift/shared';
import { Rng } from '../rng';
import {
  BOT_ATTACK_RESEND_MS,
  BOT_CAST_DELAY_MS,
  BOT_ENGAGE_EXTRA,
  BOT_FOLLOW_GAP_MELEE,
  BOT_FOLLOW_GAP_RANGED,
  BOT_RESUME_HP,
  BOT_RETREAT_HP,
  BOT_TOWER_MARGIN,
  BOT_TOWER_TANK_SHOTS,
  BOT_WAVE_CLEAR_MIN,
  BOT_RECALL_QUIET_MS,
  BOT_RECALL_SAFE_RADIUS,
  BOT_SHOP_INTERVAL_MS,
  BOT_UPGRADE_RATIO,
  BOT_CHANNEL_AIM_RANGE, BOT_CHANNEL_CAST_RANGE,
  BOT_BOSS_ALLIES,
  BOT_BOSS_ALLY_RADIUS,
  BOT_BOSS_LEVEL,
  BOT_CAMP_AVOID_MS,
  BOT_CAMP_CONTEST_RADIUS,
  BOT_CAMP_HP_RESERVE,
  BOT_CAMP_TOWER_MARGIN,
  BOT_GANK_HP,
  BOT_GANK_RANGE,
  BOT_INVADE_LEVEL,
  BOT_JUNGLE_WAIT_MS,
  BOT_LANER_CAMP_HP,
  BOT_LANER_CAMP_RANGE,
  BOT_STUCK_LONG_DIST,
  BOT_STUCK_LONG_MS,
  BOT_BUSH_CHECK_HP,
  BOT_BUSH_CHECK_RANGE,
  BOT_BUSH_MEMORY_MS,
  BOT_BOSS_GATHER_RADIUS,
  BOT_FIGHT_RADIUS,
  SIDESTEP_MS,
  STUCK_CHECK_MS,
  STUCK_MIN_MOVE,
} from '../tuning';
import type { SimCamp, SimHero, SimNpc, SimUnit } from '../types';
import { canMove, isHero, isTargetableBy } from '../units';
import type { World } from '../World';
import { canRecall } from '../systems/recall';
import { buyBlocker, canShop, sellRefund } from '../systems/shop';
import { campDamageEstimate, campMonsters, campResetting, campSide, freshMonsters } from './camps';
import { makePath, pointAt, project, steerToward, type NavPath } from './nav';
import { NavFollower, navGrid } from './pathfind';
import { teamPlanners, type Job, type TeamCall } from './team';

export type BotRole = 'lane' | 'jungle';

export interface BotOptions {
  /** Lane to play (default: by team spawn index). Implies role 'lane' unless `role` is given. */
  lane?: LaneId;
  /** Role (default: by team spawn index, see botRole). */
  role?: BotRole;
}

/**
 * Default role for a team spawn index: one laner per map lane (map order), then a jungler when the
 * map has non-boss camps, then extra laners from the last lane backwards.
 */
export function botRole(world: World, spawnIndex: number): { role: BotRole; lane: LaneId | undefined } {
  const lanes = world.map.lanes.map((l) => l.id);
  const n = lanes.length;
  if (n === 0) return { role: 'lane', lane: undefined };
  const jungle = world.camps.some((c) => c.def.kind !== 'boss');
  const i = Math.max(0, spawnIndex);
  if (i < n) return { role: 'lane', lane: lanes[i] };
  if (jungle && i === n) return { role: 'jungle', lane: lanes[Math.min(1, n - 1)] };
  const extra = i - n - (jungle ? 1 : 0);
  return { role: 'lane', lane: lanes[n - 1 - (extra % n)] };
}

/** What a skill is good for, derived from its SkillDef. */
export interface SkillPlan {
  /** Some shape / zone / target filter hits enemies. */
  offensive: boolean;
  /** Top-level dash / blink: 'toward' the aim, 'away' from it, or none. */
  mobility: 'toward' | 'away' | null;
  /** Distance at which casting makes sense (castRange; self skills: their area radius). */
  range: number;
  /** 'unit' skills that only accept some kinds (from their target filter). */
  kinds?: readonly string[];
}

const planCache = new WeakMap<SkillDef, SkillPlan>();

function hitsEnemies(v: unknown, depth = 0): boolean {
  if (!v || typeof v !== 'object' || depth > 12) return false;
  if (Array.isArray(v)) return v.some((x) => hitsEnemies(x, depth + 1));
  const o = v as Record<string, unknown>;
  const f = o['filter'] as { team?: unknown } | undefined;
  if (f && f.team === 'enemy') return true;
  // trap triggers / zone groups / nested scripts
  return Object.values(o).some((x) => typeof x === 'object' && hitsEnemies(x, depth + 1));
}

function selfArea(actions: readonly SkillAction[]): number {
  for (const a of actions) {
    if (a.kind === 'circle' || a.kind === 'cone') return a.radius;
    if (a.kind === 'zone' && a.shape.type === 'circle') return a.shape.radius;
  }
  return 0;
}

export function skillPlan(skill: SkillDef): SkillPlan {
  const cached = planCache.get(skill);
  if (cached) return cached;
  let mobility: SkillPlan['mobility'] = null;
  for (const a of skill.actions) {
    if (a.kind === 'dash') mobility = a.to === 'awayFromAim' ? 'away' : 'toward';
    else if (a.kind === 'blink' || a.kind === 'leapToTarget') mobility = 'toward';
    if (mobility) break;
  }
  const offensive = hitsEnemies(skill.actions);
  let range = skill.castRange;
  if (skill.actions.some((a) => a.kind === 'channel')) range = Math.min(range, BOT_CHANNEL_CAST_RANGE);
  if (skill.targeting === 'self') range = selfArea(skill.actions) || 200;
  let kinds: readonly string[] | undefined;
  if (skill.targeting === 'unit') {
    for (const a of skill.actions) if (a.kind === 'target' && a.filter.kinds) kinds = a.filter.kinds;
  }
  const plan: SkillPlan = { offensive, mobility, range, ...(kinds ? { kinds } : {}) };
  planCache.set(skill, plan);
  return plan;
}

function hashId(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const SLOTS: readonly SkillSlot[] = [3, 1, 2];

export class HeroBot {
  readonly heroId: string;
  role: BotRole;
  /** Created with an explicit lane / role: the team planner leaves it alone. */
  readonly fixedJob: boolean;
  /** Lane played (jungler: the lane it helps while no camp is worth waiting for). */
  lane: LaneId;
  /** [fountain, ...lane waypoints] of `lane`. */
  path: NavPath;
  mode: 'lane' | 'retreat' = 'lane';
  /** Camp being farmed ('' = none). */
  campId = '';
  /** Counters (tests / headless stats). */
  readonly stats = {
    casts: 0,
    levelUps: 0,
    retreats: 0,
    attacks: 0,
    recalls: 0,
    buys: 0,
    sells: 0,
    /** Camps cleared while this bot fought them. */
    camps: 0,
    /** Camps dropped after a leash reset. */
    campResets: 0,
    /** Side-steps (short stuck) / long stuck episodes (BOT_STUCK_LONG_MS without progress). */
    stuck: 0,
    stuckLong: 0,
  };
  readonly nav = new NavFollower();
  private readonly lanePaths = new Map<LaneId, NavPath>();
  private readonly world: World;
  private readonly rng: Rng;
  private seq = 0;
  private attackId = '';
  private lastAttackAt = -1e9;
  private nextCastAt = 0;
  private towerFleeUntil = 0;
  private stuckAt = -1;
  private stuckX = 0;
  private stuckY = 0;
  private sidestepUntil = 0;
  private sidestepSign = 1;
  private nextShopAt = 0;
  private campEngaged = false;
  private nextCampPickAt = 0;
  private readonly campAvoid = new Map<string, number>();
  private idleLaneAt = -1;
  private moveAnchorX = 0;
  private moveAnchorY = 0;
  private moveAnchorAt = -1;
  private lastWalkTick = -2;
  /** Last position where each enemy hero was seen (only while it is visible to the bot's team). */
  private readonly lastSeen = new Map<string, { x: number; y: number; at: number }>();
  /** Bush to check: an enemy hero the team SAW vanish into it (BOT_BUSH_MEMORY_MS). */
  hunt: { id: string; x: number; y: number; until: number } | null = null;

  constructor(world: World, heroId: string, opts: BotOptions = {}) {
    this.world = world;
    this.heroId = heroId;
    this.rng = new Rng((world.seed ^ hashId(heroId)) >>> 0);
    const hero = world.heroes.get(heroId)!;
    // taking over a player's hero (disconnect): continue its input sequence (older seqs are stale)
    this.seq = hero.lastQueuedSeq;
    const lanes = world.map.lanes;
    const base = world.map.bases[hero.team];
    for (const l of lanes) this.lanePaths.set(l.id, makePath([base.fountain, ...l.waypoints[hero.team]]));
    const def = botRole(world, hero.spawnIndex);
    const given = opts.lane && lanes.find((l) => l.id === opts.lane) ? opts.lane : undefined;
    this.role = opts.role ?? (given ? 'lane' : def.role);
    this.lane = given ?? def.lane ?? 'top';
    this.path = this.lanePaths.get(this.lane) ?? makePath([base.fountain]);
    this.fixedJob = !!given || opts.role !== undefined;
  }

  get job(): Job {
    return this.role === 'jungle' ? 'jungle' : this.lane;
  }

  /** New job from the team planner. */
  setJob(job: Job): void {
    if (job === this.job) return;
    this.dropCamp();
    this.idleLaneAt = -1;
    this.role = job === 'jungle' ? 'jungle' : 'lane';
    if (job !== 'jungle') this.setLane(job);
  }

  private setLane(id: LaneId): void {
    const p = this.lanePaths.get(id);
    if (!p || id === this.lane) return;
    this.lane = id;
    this.path = p;
  }

  /** One decision per tick: queue commands for this tick's input system. */
  think(): void {
    const world = this.world;
    const hero = world.heroes.get(this.heroId);
    if (!hero) return;
    this.levelSkills(hero);
    this.shop(hero);
    if (hero.dead) {
      this.mode = 'lane';
      this.attackId = '';
      this.lastSeen.clear();
      this.hunt = null;
      this.dropCamp();
      this.nav.invalidate();
      return;
    }
    this.updateMemory(hero);
    const hpPct = hero.hp / Math.max(1, hero.stats.maxHp);
    if (this.mode === 'lane' && hpPct < BOT_RETREAT_HP) {
      this.mode = 'retreat';
      this.stats.retreats++;
    } else if (this.mode === 'retreat' && hpPct >= BOT_RESUME_HP) this.mode = 'lane';

    // channel with live aim (Rex 3, Lumen 3): stand still and keep the cursor on the nearest enemy hero.
    // A retreating bot walks away instead when the channel can be cancelled by moving.
    const ch = hero.channel;
    if (ch && ch.action.aim === 'live' && !(this.mode === 'retreat' && (ch.action.interruptedBy ?? ['cc']).includes('move'))) {
      const foe = nearest(hero, this.enemyHeroes(hero), BOT_CHANNEL_AIM_RANGE);
      const aim = foe ?? (hero.attackTargetId ? world.getUnit(hero.attackTargetId) : undefined);
      if (aim) {
        this.input(hero, { x: 0, y: 0 }, aim);
        return;
      }
    }
    if (this.mode === 'retreat') {
      this.dropCamp();
      this.retreat(hero);
      return;
    }
    const now = world.timeMs;
    for (const n of world.npcs.values()) {
      if (n.structure && !n.dead && n.team !== hero.team && n.targetId === hero.id) this.towerFleeUntil = now + 1500;
    }
    const danger = this.dangerousTowers(hero);
    const pr = project(this.path, hero.x, hero.y);
    const myS = pr.s;
    if (now < this.towerFleeUntil || this.inDanger(danger, hero.x, hero.y, hero.radius)) {
      this.stopAttack(hero);
      if (pr.dist < 300) this.moveTo(hero, this.safeCap(danger, hero, myS) - 60, 30);
      else {
        // off the lane (jungle): back off toward home for a moment instead of dithering on the range edge
        this.towerFleeUntil = Math.max(this.towerFleeUntil, now + 1000);
        this.navWalk(hero, world.map.bases[hero.team].fountain);
      }
      return;
    }
    // an enemy hero we saw slip into a bush: go and check it (reveals it per the bush rules)
    if (this.checkBush(hero, danger)) return;
    // team fight / boss party
    const call = teamPlanners(world)[hero.team].callFor(hero.id);
    if (call && this.answerCall(hero, call, danger)) return;
    // jungle camp (jungler, or a laner with nothing to do on its lane)
    const camp = this.campTask(hero, danger);
    if (camp) {
      const foe = this.heroThreat(hero, danger);
      if (foe) {
        this.fight(hero, foe);
        return;
      }
      if (this.farm(hero, camp)) return;
    }
    if (this.role === 'jungle' && !camp && this.junglerIdle(hero, danger)) return;
    const target = this.chooseTarget(hero, danger);
    if (target) {
      this.fight(hero, target);
      return;
    }
    this.stopAttack(hero);
    // nothing to fight: walk to the lane position (behind the allied wave, outside dangerous towers)
    const goal = Math.min(this.desiredProgress(hero), this.safeCap(danger, hero, myS));
    this.moveTo(hero, goal, 40);
  }

  // ── shop ──

  /** Items this bot wants, in buying order: boots first, then cheapest (ties: id). */
  wishList(hero: SimHero): ItemDef[] {
    const boots = (d: ItemDef) => ((d.stats.moveSpeed ?? 0) > 0 ? 0 : 1);
    return Object.values(ITEMS)
      .filter((d) => (ITEM_CLASSES[d.id] ?? []).includes(hero.heroClass))
      .sort((a, b) => boots(a) - boots(b) || a.cost - b.cost || (a.id < b.id ? -1 : 1));
  }

  private shop(hero: SimHero): void {
    const world = this.world;
    if (world.timeMs < this.nextShopAt || !canShop(world, hero)) return;
    this.nextShopAt = world.timeMs + BOT_SHOP_INTERVAL_MS;
    const wish = this.wishList(hero).filter((d) => !hero.items.includes(d.id));
    const free = hero.items.some((id) => !id);
    if (free) {
      const next = wish[0];
      if (next && !buyBlocker(world, hero, next.id) && world.enqueueBuy(hero.id, { itemId: next.id }) === 'ok') this.stats.buys++;
      return;
    }
    // full: replace the cheapest non-boots item by a much better one
    let slot = -1;
    let cheapest: ItemDef | undefined;
    hero.items.forEach((id, i) => {
      const d = ITEMS[id];
      if (!d || (d.stats.moveSpeed ?? 0) > 0) return;
      if (!cheapest || d.cost < cheapest.cost) {
        cheapest = d;
        slot = i;
      }
    });
    if (!cheapest) return;
    const budget = hero.gold + sellRefund(cheapest);
    const better = wish.find((d) => d.cost >= cheapest!.cost * BOT_UPGRADE_RATIO && d.cost <= budget);
    if (!better) return;
    if (world.enqueueSell(hero.id, { slot }) === 'ok') this.stats.sells++;
    if (world.enqueueBuy(hero.id, { itemId: better.id }) === 'ok') this.stats.buys++;
  }

  // ── skills ──

  private levelSkills(hero: SimHero): void {
    if (hero.skillPoints <= 0 || !hero.def) return;
    let slot: SkillSlot | null = null;
    if (canLevelSkill(3, hero.skillRanks[2], hero.level, hero.skillPoints)) slot = 3;
    else {
      const ok1 = canLevelSkill(1, hero.skillRanks[0], hero.level, hero.skillPoints);
      const ok2 = canLevelSkill(2, hero.skillRanks[1], hero.level, hero.skillPoints);
      if (ok1 && (!ok2 || hero.skillRanks[0] <= hero.skillRanks[1])) slot = 1;
      else if (ok2) slot = 2;
    }
    if (!slot) return;
    if (this.world.enqueueLevelSkill(hero.id, { slot }) === 'ok') this.stats.levelUps++;
  }

  private ready(hero: SimHero, slot: SkillSlot): SkillDef | null {
    const skill = hero.def?.skills[slot - 1];
    if (!skill || hero.skillRanks[slot - 1]! <= 0) return null;
    if (this.world.timeMs < hero.cooldownEnds[slot - 1]!) return null;
    return skill;
  }

  private cast(hero: SimHero, slot: SkillSlot, point: Vec2, targetId?: string): void {
    const r = this.world.enqueueCast(hero.id, { slot, point: { x: point.x, y: point.y }, ...(targetId ? { targetId } : {}) });
    if (r === 'ok') this.stats.casts++;
    this.nextCastAt = this.world.timeMs + this.rng.range(BOT_CAST_DELAY_MS.min, BOT_CAST_DELAY_MS.max);
  }

  private castSkills(hero: SimHero, target: SimUnit): void {
    const world = this.world;
    if (world.timeMs < this.nextCastAt || hero.casting || hero.channel) return;
    const foes = this.enemyHeroes(hero);
    for (const slot of SLOTS) {
      const skill = this.ready(hero, slot);
      if (!skill) continue;
      const plan = skillPlan(skill);
      if (plan.mobility === 'away') continue; // kept for escapes
      if (!plan.offensive) {
        // self / ally skill: use it while trading with a hero
        const near = nearest(hero, foes, hero.stats.attackRange + 250);
        if (near) {
          this.cast(hero, slot, near);
          return;
        }
        continue;
      }
      if (plan.kinds && !plan.kinds.includes('hero') && !plan.kinds.includes(target.kind)) continue;
      const heroTarget = foes
        .filter((f) => (!plan.kinds || plan.kinds.includes('hero')) && centerReach(hero, f) <= plan.range * 0.95)
        .sort((a, b) => a.hp / a.stats.maxHp - b.hp / b.stats.maxHp)[0];
      if (heroTarget) {
        this.cast(hero, slot, heroTarget, skill.targeting === 'unit' ? heroTarget.id : undefined);
        return;
      }
      // jungle clear with basic skills (the ult only on the boss)
      if ((target.kind === 'monster' && slot !== 3) || target.kind === 'boss') {
        if ((!plan.kinds || plan.kinds.includes(target.kind)) && centerReach(hero, target) <= plan.range * 0.95) {
          this.cast(hero, slot, target, skill.targeting === 'unit' ? target.id : undefined);
          return;
        }
        continue;
      }
      // wave clear with basic skills (never the ult)
      if (slot !== 3 && target.kind === 'minion' && hero.hp / hero.stats.maxHp > 0.5 && centerReach(hero, target) <= plan.range * 0.95) {
        let around = 0;
        for (const n of world.npcs.values()) {
          if (n.minion && !n.dead && n.team !== hero.team && Math.hypot(n.x - target.x, n.y - target.y) <= 250) around++;
        }
        if (around >= BOT_WAVE_CLEAR_MIN && (!plan.kinds || plan.kinds.includes('minion'))) {
          this.cast(hero, slot, target, skill.targeting === 'unit' ? target.id : undefined);
          return;
        }
      }
    }
  }

  // ── targets ──

  private enemyHeroes(hero: SimHero): SimHero[] {
    const out: SimHero[] = [];
    for (const h of this.world.heroes.values()) if (h.team !== hero.team && isTargetableBy(hero.team, h) && this.world.vision.canSeeUnit(hero.team, h)) out.push(h);
    return out;
  }

  /** Enemy towers that would shoot the bot (alive, armed, not busy with an allied minion / summon in range). */
  private dangerousTowers(hero: SimHero): SimNpc[] {
    const out: SimNpc[] = [];
    for (const n of this.world.npcs.values()) {
      const info = n.structure;
      if (!info || n.dead || n.team === hero.team || info.damage <= 0) continue;
      const t = n.targetId ? this.world.getUnit(n.targetId) : undefined;
      let tanked = !!t && !t.dead && !isHero(t) && t.team === hero.team;
      if (tanked) {
        // enough allied minion / summon HP in range to keep the tower busy for a few shots
        let hp = 0;
        for (const u of this.world.allUnits()) {
          if (u.dead || isHero(u) || u.team !== hero.team || u.kind === 'tower' || u.kind === 'nexus') continue;
          if (Math.hypot(u.x - n.x, u.y - n.y) - u.radius - n.radius <= info.range) hp += u.hp;
        }
        tanked = hp >= info.damage * BOT_TOWER_TANK_SHOTS;
      }
      if (!tanked) out.push(n);
    }
    return out;
  }

  private inDanger(towers: readonly SimNpc[], x: number, y: number, r: number): boolean {
    for (const t of towers) {
      if (Math.hypot(x - t.x, y - t.y) - t.radius - r <= t.structure!.range + BOT_TOWER_MARGIN) return true;
    }
    return false;
  }

  /**
   * Would attacking `u` put us in a dangerous tower's range? Checks the spot we would attack from: on
   * the line from `u` toward us, at attack reach (not the target's own position: a melee hero can hit
   * a minion standing just outside a tower range from the safe side).
   */
  private attackSpotInDanger(towers: readonly SimNpc[], hero: SimHero, u: SimUnit): boolean {
    if (towers.length === 0) return false;
    const dx = hero.x - u.x;
    const dy = hero.y - u.y;
    const d = Math.hypot(dx, dy);
    const reach = Math.min(d, u.radius + hero.radius + hero.stats.attackRange * 0.9);
    const x = d > 1e-6 ? u.x + (dx / d) * reach : u.x;
    const y = d > 1e-6 ? u.y + (dy / d) * reach : u.y;
    return this.inDanger(towers, x, y, hero.radius);
  }

  /** Highest progress reachable from `fromS` along the path without entering a dangerous tower range. */
  private safeCap(towers: readonly SimNpc[], hero: SimHero, fromS: number): number {
    if (towers.length === 0) return this.path.length;
    const step = 48;
    let s = Math.max(0, fromS);
    // currently in danger: walk back until safe
    if (this.inDanger(towers, ...xy(pointAt(this.path, s)), hero.radius)) {
      while (s > 0 && this.inDanger(towers, ...xy(pointAt(this.path, s)), hero.radius)) s -= step;
      return Math.max(0, s);
    }
    while (s < this.path.length) {
      const next = s + step;
      if (this.inDanger(towers, ...xy(pointAt(this.path, next)), hero.radius)) return s;
      s = next;
    }
    return this.path.length;
  }

  private chooseTarget(hero: SimHero, danger: readonly SimNpc[]): SimUnit | undefined {
    const world = this.world;
    const now = world.timeMs;
    const range = hero.stats.attackRange;
    const engage = range + BOT_ENGAGE_EXTRA;
    const hpPct = hero.hp / Math.max(1, hero.stats.maxHp);
    let heroPick: SimUnit | undefined;
    let heroScore = Infinity;
    let minion: SimUnit | undefined;
    let minionScore = Infinity;
    let structure: SimUnit | undefined;
    let structureD = Infinity;
    let anyHero: SimUnit | undefined;
    let anyHeroD = Infinity;
    for (const u of world.allUnits()) {
      if (u.team === hero.team || u.team === 'neutral' || u.invulnerable || !isTargetableBy(hero.team, u)) continue;
      if (!world.vision.canSeeUnit(hero.team, u)) continue; // fog / bush: bots only know what their team sees
      const d = edge(hero, u);
      if (d > engage) continue;
      if (u.kind === 'tower' || u.kind === 'nexus') {
        const shoots = (u as SimNpc).structure?.damage ?? 0;
        if (shoots > 0 && danger.includes(u as SimNpc)) continue;
        if (d < structureD) {
          structureD = d;
          structure = u;
        }
        continue;
      }
      // never follow a target under a tower that would shoot us
      if (this.attackSpotInDanger(danger, hero, u)) continue;
      if (isHero(u)) {
        const hitMe = (hero.damagedBy.get(u.id) ?? -1e9) > now - 3000;
        const low = u.hp / u.stats.maxHp < 0.35;
        const close = d <= range + 150;
        const brave = hpPct >= 0.45 || u.hp / u.stats.maxHp < hpPct;
        if ((hitMe || ((low || close) && brave)) && d < heroScore) {
          heroScore = d;
          heroPick = u;
        }
        if (hpPct >= 0.6 && d < anyHeroD) {
          anyHeroD = d;
          anyHero = u;
        }
        continue;
      }
      if (u.kind === 'monster' || u.kind === 'boss') continue;
      // weakest minion in reach (last hits), else nearest
      const score = d <= range + 60 ? u.hp : 1e6 + d;
      if (score < minionScore) {
        minionScore = score;
        minion = u;
      }
    }
    // a safe structure in reach (allied minions tank it) beats farming: that is how lanes push
    if (!heroPick && structure && structureD <= range + 100) return structure;
    return heroPick ?? minion ?? structure ?? anyHero;
  }

  /** Enemy hero worth answering right away: it hit us, or it is close / low and we are not weaker. */
  private heroThreat(hero: SimHero, danger: readonly SimNpc[]): SimHero | undefined {
    const now = this.world.timeMs;
    const range = hero.stats.attackRange;
    const engage = range + BOT_ENGAGE_EXTRA;
    const hpPct = hero.hp / Math.max(1, hero.stats.maxHp);
    let best: SimHero | undefined;
    let bestD = Infinity;
    for (const u of this.enemyHeroes(hero)) {
      if (u.invulnerable) continue;
      const d = edge(hero, u);
      if (d > engage || this.attackSpotInDanger(danger, hero, u)) continue;
      const hitMe = (hero.damagedBy.get(u.id) ?? -1e9) > now - 3000;
      const low = u.hp / u.stats.maxHp < 0.35;
      const close = d <= range + 150;
      const brave = hpPct >= 0.45 || u.hp / u.stats.maxHp < hpPct;
      if ((hitMe || ((low || close) && brave)) && d < bestD) {
        bestD = d;
        best = u;
      }
    }
    return best;
  }

  /** Progress of the allied minion front on this bot's lane (-1 = no wave). */
  private waveFront(hero: SimHero): number {
    let front = -1;
    for (const n of this.world.npcs.values()) {
      const info = n.minion;
      if (!info || n.dead || n.team !== hero.team || info.lane !== this.lane) continue;
      const pr = project(this.path, n.x, n.y);
      if (pr.dist < 400 && pr.s > front) front = pr.s;
    }
    return front;
  }

  // ── bush memory ──

  /**
   * Remembers where visible enemy heroes are; one that was visible on the previous tick and is now
   * hidden next to / in a bush (not dead, not far away) becomes the bush to check. Enemies the team
   * never saw stay unknown: nothing here reads the position of a hidden hero.
   */
  private updateMemory(hero: SimHero): void {
    const world = this.world;
    const now = world.timeMs;
    for (const h of world.heroes.values()) {
      if (h.team === hero.team) continue;
      if (h.dead) {
        this.lastSeen.delete(h.id);
        if (this.hunt?.id === h.id) this.hunt = null;
        continue;
      }
      if (isTargetableBy(hero.team, h) && world.vision.canSeeUnit(hero.team, h)) {
        const seen = this.lastSeen.get(h.id);
        if (seen) {
          seen.x = h.x;
          seen.y = h.y;
          seen.at = now;
        } else this.lastSeen.set(h.id, { x: h.x, y: h.y, at: now });
        if (this.hunt?.id === h.id) this.hunt = null;
        continue;
      }
      const seen = this.lastSeen.get(h.id);
      if (!seen) continue;
      this.lastSeen.delete(h.id);
      if (now - seen.at > TICK_MS * 2) continue; // not a fresh disappearance
      if (Math.hypot(seen.x - hero.x, seen.y - hero.y) > BOT_BUSH_CHECK_RANGE) continue;
      const spot = bushSpotNear(world, seen);
      if (!spot) continue; // vanished into the fog / stealth, not into a bush
      const cur = this.hunt;
      if (cur && Math.hypot(cur.x - hero.x, cur.y - hero.y) <= Math.hypot(spot.x - hero.x, spot.y - hero.y)) continue;
      this.hunt = { id: h.id, x: spot.x, y: spot.y, until: seen.at + BOT_BUSH_MEMORY_MS };
    }
  }

  /** Walks into the remembered bush while healthy and safe; false = nothing to check (or gave up). */
  private checkBush(hero: SimHero, danger: readonly SimNpc[]): boolean {
    const h = this.hunt;
    if (!h) return false;
    const now = this.world.timeMs;
    const hpPct = hero.hp / Math.max(1, hero.stats.maxHp);
    if (now > h.until || hpPct < BOT_BUSH_CHECK_HP || this.campEngaged || this.inDanger(danger, h.x, h.y, hero.radius)) {
      this.hunt = null;
      return false;
    }
    if (Math.hypot(h.x - hero.x, h.y - hero.y) <= hero.radius + 16) {
      this.hunt = null; // reached the spot and saw nothing (it would have been revealed)
      return false;
    }
    // a visible hero to answer comes first
    if (this.heroThreat(hero, danger)) return false;
    this.stopAttack(hero);
    this.navWalk(hero, h);
    return true;
  }

  // ── team calls ──

  /** Goes to the team fight / boss and takes part in it. false = nothing to do there (play on as usual). */
  /** In the middle of a jungle camp (already hit it). */
  get farming(): boolean {
    return this.campId !== '' && this.campEngaged;
  }

  private answerCall(hero: SimHero, call: TeamCall, danger: readonly SimNpc[]): boolean {
    const d = Math.hypot(call.x - hero.x, call.y - hero.y);
    const foe = this.heroThreat(hero, danger) ?? (d <= BOT_FIGHT_RADIUS ? this.fightTarget(hero, call, danger) : undefined);
    if (foe) {
      this.fight(hero, foe);
      return true;
    }
    if (call.kind === 'boss' && call.attacking && d <= BOT_BOSS_GATHER_RADIUS * 1.5) {
      if (this.campId !== call.camp!.id) {
        this.campId = call.camp!.id;
        this.campEngaged = false;
      }
      return this.farm(hero, call.camp!);
    }
    this.stopAttack(hero);
    // boss: wait beside it until the party is complete
    if (d > (call.kind === 'boss' ? BOT_BOSS_GATHER_RADIUS * 0.6 : 200)) this.navWalk(hero, call);
    else this.input(hero, { x: 0, y: 0 }, call);
    return true;
  }

  /** Enemy hero to focus in a team fight: weakest one we can reach safely, near ones preferred. */
  private fightTarget(hero: SimHero, call: TeamCall, danger: readonly SimNpc[]): SimHero | undefined {
    let best: SimHero | undefined;
    let bestScore = Infinity;
    for (const f of this.enemyHeroes(hero)) {
      if (f.invulnerable || Math.hypot(f.x - call.x, f.y - call.y) > BOT_FIGHT_RADIUS * 1.2 || this.attackSpotInDanger(danger, hero, f)) continue;
      const score = Math.max(0, edge(hero, f) - hero.stats.attackRange) + (f.hp / f.stats.maxHp) * 400;
      if (score < bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }

  // ── jungle ──

  private dropCamp(): void {
    this.campId = '';
    this.campEngaged = false;
  }

  private hasJunglerBot(team: string): boolean {
    for (const b of this.world.bots.values()) {
      if (b !== this && b.role === 'jungle' && this.world.heroes.get(b.heroId)?.team === team) return true;
    }
    return false;
  }

  /** Can this bot take `camp` now (see file header)? */
  private campOk(hero: SimHero, camp: SimCamp, danger: readonly SimNpc[]): boolean {
    const world = this.world;
    if (camp.alive.length === 0 || campResetting(world, camp)) return false;
    if ((this.campAvoid.get(camp.id) ?? -1) > world.timeMs) return false;
    const side = campSide(world, camp);
    const boss = camp.def.kind === 'boss';
    const hpPct = hero.hp / Math.max(1, hero.stats.maxHp);
    const d = Math.hypot(camp.x - hero.x, camp.y - hero.y);
    if (this.role === 'lane') {
      if (boss || side !== hero.team || d > BOT_LANER_CAMP_RANGE || hpPct < BOT_LANER_CAMP_HP) return false;
      if (camp.def.reward?.type === 'buff' && this.hasJunglerBot(hero.team)) return false;
      if (this.waveFront(hero) >= 0) return false;
      for (const b of world.bots.values()) if (b !== this && b.campId === camp.id) return false;
    } else if (boss) {
      if (hero.level < BOT_BOSS_LEVEL || hpPct < 0.8) return false;
      let allies = 0;
      for (const h of world.heroes.values()) {
        if (h === hero || h.dead || h.team !== hero.team) continue;
        if (Math.hypot(h.x - camp.x, h.y - camp.y) <= BOT_BOSS_ALLY_RADIUS && h.hp >= h.stats.maxHp * 0.6) allies++;
      }
      if (allies < BOT_BOSS_ALLIES) return false;
    } else if (side !== hero.team && hero.level < BOT_INVADE_LEVEL) return false;
    // contested / under an enemy tower
    for (const f of this.enemyHeroes(hero)) if (Math.hypot(f.x - camp.x, f.y - camp.y) <= BOT_CAMP_CONTEST_RADIUS) return false;
    for (const t of danger) {
      if (Math.hypot(camp.x - t.x, camp.y - t.y) <= t.structure!.range + t.radius + BOT_CAMP_TOWER_MARGIN) return false;
    }
    if (boss) return true;
    const cost = campDamageEstimate(hero, campMonsters(world, camp));
    return hero.hp - cost >= hero.stats.maxHp * BOT_CAMP_HP_RESERVE;
  }

  /** Keeps / picks the camp to farm; undefined = none. */
  private campTask(hero: SimHero, danger: readonly SimNpc[]): SimCamp | undefined {
    const world = this.world;
    const now = world.timeMs;
    if (this.campId) {
      const camp = world.camps.find((c) => c.id === this.campId);
      const engaged = !!camp && camp.aggro.has(hero.id);
      if (engaged) this.campEngaged = true;
      if (!camp || camp.alive.length === 0) {
        if (this.campEngaged) this.stats.camps++;
        this.dropCamp();
      } else if (campResetting(world, camp)) {
        // leash reset: stop hitting it, leave it alone for a while
        if (this.campEngaged) this.stats.campResets++;
        this.campAvoid.set(camp.id, now + BOT_CAMP_AVOID_MS);
        this.stopAttack(hero);
        this.dropCamp();
      } else if (!engaged && !this.campOk(hero, camp, danger)) {
        this.dropCamp();
      } else return camp;
    }
    if (now < this.nextCampPickAt) return undefined;
    this.nextCampPickAt = now + 500;
    let best: SimCamp | undefined;
    let bestD = Infinity;
    for (const camp of world.camps) {
      const d = Math.hypot(camp.x - hero.x, camp.y - hero.y);
      if (d >= bestD || !this.campOk(hero, camp, danger)) continue;
      best = camp;
      bestD = d;
    }
    if (best) {
      this.campId = best.id;
      this.campEngaged = false;
    }
    return best;
  }

  /** Fights the camp: weakest monster first, walking around walls to reach it. */
  private farm(hero: SimHero, camp: SimCamp): boolean {
    const monsters = campMonsters(this.world, camp);
    let target: SimNpc | undefined;
    for (const m of monsters) {
      if (m.invulnerable) continue;
      if (!target || m.hp < target.hp - 1e-6 || (Math.abs(m.hp - target.hp) < 1e-6 && edge(hero, m) < edge(hero, target))) target = m;
    }
    if (!target) return false;
    if (!this.campEngaged && !camp.aggro.has(hero.id) && edge(hero, target) > hero.stats.attackRange + 150) {
      // walk there first (no attack lock: the straight-line approach would get stuck on rocks)
      this.stopAttack(hero);
      this.navWalk(hero, target);
      return true;
    }
    this.campEngaged = true;
    this.fight(hero, target);
    return true;
  }

  /** Jungler without a camp: gank a low enemy hero nearby, or wait at the next camp. false = play a lane. */
  private junglerIdle(hero: SimHero, danger: readonly SimNpc[]): boolean {
    const world = this.world;
    const now = world.timeMs;
    const hpPct = hero.hp / Math.max(1, hero.stats.maxHp);
    if (hpPct >= 0.5) {
      let foe: SimHero | undefined;
      let fd = Infinity;
      for (const f of this.enemyHeroes(hero)) {
        const d = Math.hypot(f.x - hero.x, f.y - hero.y);
        if (d > BOT_GANK_RANGE || f.hp / f.stats.maxHp >= BOT_GANK_HP || f.invulnerable) continue;
        if (this.attackSpotInDanger(danger, hero, f)) continue;
        if (d < fd) {
          fd = d;
          foe = f;
        }
      }
      if (foe) {
        this.fight(hero, foe);
        return true;
      }
    }
    const threat = this.heroThreat(hero, danger);
    if (threat) {
      this.fight(hero, threat);
      return true;
    }
    // too weak for every camp that is up → go heal
    let upButStrong = false;
    let wait: SimCamp | undefined;
    let waitAt = Infinity;
    let waitD = Infinity;
    for (const camp of world.camps) {
      if (campSide(world, camp) !== hero.team) continue;
      if (camp.alive.length > 0) {
        if (!campResetting(world, camp)) upButStrong = true;
        continue;
      }
      if ((this.campAvoid.get(camp.id) ?? -1) > now || camp.spawnAt - now > BOT_JUNGLE_WAIT_MS) continue;
      // fresh camp: full monsters; skip the ones we could not take anyway
      if (hero.stats.maxHp - campDamageEstimate(hero, freshMonsters(camp)) < hero.stats.maxHp * BOT_CAMP_HP_RESERVE) continue;
      const d = Math.hypot(camp.x - hero.x, camp.y - hero.y);
      if (camp.spawnAt < waitAt - 1 || (Math.abs(camp.spawnAt - waitAt) <= 1 && d < waitD)) {
        wait = camp;
        waitAt = camp.spawnAt;
        waitD = d;
      }
    }
    if (upButStrong && hpPct < 0.6) {
      this.mode = 'retreat';
      this.stats.retreats++;
      this.retreat(hero);
      return true;
    }
    if (wait) {
      this.idleLaneAt = -1;
      this.stopAttack(hero);
      if (Math.hypot(wait.x - hero.x, wait.y - hero.y) > 180) this.navWalk(hero, wait);
      else this.input(hero, { x: 0, y: 0 }, wait);
      return true;
    }
    // help the nearest lane meanwhile (re-chosen every few seconds)
    if (this.idleLaneAt < 0 || now - this.idleLaneAt > 5000) {
      this.idleLaneAt = now;
      let bestLane: LaneId | undefined;
      let bestD = Infinity;
      for (const [id, p] of this.lanePaths) {
        const d = project(p, hero.x, hero.y).dist;
        if (d < bestD) {
          bestD = d;
          bestLane = id;
        }
      }
      if (bestLane) this.setLane(bestLane);
    }
    return false;
  }

  /** Progress the bot wants to hold on its lane. */
  private desiredProgress(hero: SimHero): number {
    const world = this.world;
    const front = this.waveFront(hero);
    if (front >= 0) return front - (hero.attack.ranged ? BOT_FOLLOW_GAP_RANGED : BOT_FOLLOW_GAP_MELEE);
    // no wave: wait in front of our outermost living tower of this lane
    let hold = -1;
    for (const n of world.npcs.values()) {
      if (!n.structure || n.dead || n.team !== hero.team || n.structure.lane !== this.lane) continue;
      const pr = project(this.path, n.x, n.y);
      if (pr.s > hold) hold = pr.s;
    }
    if (hold >= 0) return hold + 100;
    return (this.path.cum[1] ?? 0) + 200;
  }

  // ── commands ──

  private attack(hero: SimHero, target: SimUnit): void {
    const now = this.world.timeMs;
    if (target.id === this.attackId && hero.attackTargetId === target.id && now - this.lastAttackAt < BOT_ATTACK_RESEND_MS) return;
    if (this.world.enqueueAttack(hero.id, { targetId: target.id }) === 'ok') {
      if (target.id !== this.attackId) this.stats.attacks++;
      this.attackId = target.id;
      this.lastAttackAt = now;
    }
  }

  private stopAttack(hero: SimHero): void {
    if (!this.attackId && !hero.attackTargetId) return;
    this.world.enqueueStopAttack(hero.id);
    this.attackId = '';
  }

  private retreat(hero: SimHero): void {
    this.stopAttack(hero);
    const world = this.world;
    const f = world.map.bases[hero.team].fountain;
    const foes = this.enemyHeroes(hero);
    const atHome = Math.hypot(hero.x - f.x, hero.y - f.y) <= FOUNTAIN_RADIUS;
    const threat = nearest(hero, foes, BOT_RECALL_SAFE_RADIUS);
    if (!atHome && !threat) {
      if (hero.recall) {
        this.input(hero, { x: 0, y: 0 }, f); // keep still while channeling
        return;
      }
      if (canRecall(hero) && world.timeMs - hero.lastDamagedAt >= BOT_RECALL_QUIET_MS) {
        if (world.enqueueRecall(hero.id) === 'ok') this.stats.recalls++;
        this.input(hero, { x: 0, y: 0 }, f);
        return;
      }
    }
    const home = this.nav.next(world, hero, f);
    const chaser = nearest(hero, foes, 450);
    if (chaser && world.timeMs >= this.nextCastAt && !hero.casting && !hero.channel) {
      for (const slot of SLOTS) {
        const skill = this.ready(hero, slot);
        if (!skill) continue;
        const plan = skillPlan(skill);
        if (plan.mobility === 'away') {
          this.cast(hero, slot, chaser);
          break;
        }
        // A damaging dash is an escape too, unless it is the ult.
        if (plan.mobility === 'toward' && (!plan.offensive || slot !== 3) && skill.targeting !== 'unit') {
          this.cast(hero, slot, home);
          break;
        }
      }
    }
    if (Math.hypot(hero.x - f.x, hero.y - f.y) <= FOUNTAIN_RADIUS * 0.6) {
      this.input(hero, { x: 0, y: 0 }, f);
      return;
    }
    this.walk(hero, home);
  }

  /** Attacks `target` (held), casts at it, and walks around walls when it is out of range behind one. */
  private fight(hero: SimHero, target: SimUnit): void {
    this.attack(hero, target);
    this.castSkills(hero, target);
    if (edge(hero, target) > hero.stats.attackRange) {
      const p = this.nav.next(this.world, hero, target);
      if (p !== target) {
        // blocked line: steer along the grid path (the attack lock stays; auto-approach takes over once clear)
        this.walk(hero, p);
        return;
      }
    }
    this.lastWalkTick = -2;
    this.input(hero, { x: 0, y: 0 }, target);
  }

  /** Walks along the lane path to progress `goal` (stands still within `tolerance`). */
  private moveTo(hero: SimHero, goal: number, tolerance: number): void {
    let p = steerToward(this.path, hero.x, hero.y, goal, tolerance);
    if (!p) {
      this.stuckAt = -1;
      this.lastWalkTick = -2;
      this.input(hero, { x: 0, y: 0 }, pointAt(this.path, goal + 200));
      return;
    }
    // a lane corner can sit on a structure (e.g. a tower placed on a waypoint): aim past it instead
    const grid = navGrid(this.world);
    if (grid.blocked[grid.tileOf(p)]) {
      const s = project(this.path, p.x, p.y).s;
      const dir = goal >= project(this.path, hero.x, hero.y).s ? 1 : -1;
      for (let k = 1; k <= 6; k++) {
        const q = pointAt(this.path, s + dir * k * 48);
        if (!grid.blocked[grid.tileOf(q)]) {
          p = q;
          break;
        }
      }
    }
    this.navWalk(hero, p);
  }

  /** Walks toward a point: straight when the line is clear, else along a grid path. */
  private navWalk(hero: SimHero, goal: Vec2): void {
    this.walk(hero, this.nav.next(this.world, hero, goal));
  }

  /** WASD toward a point, with a side-step (and a re-plan) when stuck on something. */
  private walk(hero: SimHero, p: Vec2): void {
    const world = this.world;
    const now = world.timeMs;
    let dx = p.x - hero.x;
    let dy = p.y - hero.y;
    const d = Math.hypot(dx, dy);
    if (d < 4) {
      this.input(hero, { x: 0, y: 0 }, p);
      return;
    }
    // long-stuck accounting (stats): wanting to move but staying in place
    if (this.lastWalkTick !== world.tick - 1 || this.moveAnchorAt < 0 || Math.hypot(hero.x - this.moveAnchorX, hero.y - this.moveAnchorY) > BOT_STUCK_LONG_DIST) {
      this.moveAnchorX = hero.x;
      this.moveAnchorY = hero.y;
      this.moveAnchorAt = now;
    } else if (now - this.moveAnchorAt >= BOT_STUCK_LONG_MS && canMove(hero)) {
      this.stats.stuckLong++;
      this.moveAnchorAt = now;
      this.nav.invalidate();
    }
    this.lastWalkTick = world.tick;
    dx /= d;
    dy /= d;
    if (this.stuckAt < 0 || now - this.stuckAt > STUCK_CHECK_MS * 2) {
      this.stuckAt = now;
      this.stuckX = hero.x;
      this.stuckY = hero.y;
    } else if (now - this.stuckAt >= STUCK_CHECK_MS) {
      if (Math.hypot(hero.x - this.stuckX, hero.y - this.stuckY) < STUCK_MIN_MOVE && now >= this.sidestepUntil && canMove(hero)) {
        this.sidestepUntil = now + SIDESTEP_MS;
        this.sidestepSign = this.rng.next() < 0.5 ? -1 : 1;
        this.stats.stuck++;
        this.nav.invalidate();
      }
      this.stuckAt = now;
      this.stuckX = hero.x;
      this.stuckY = hero.y;
    }
    if (now < this.sidestepUntil) {
      const a = (70 * Math.PI * this.sidestepSign) / 180;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const rx = dx * c - dy * s;
      dy = dx * s + dy * c;
      dx = rx;
    }
    this.input(hero, { x: dx, y: dy }, p);
  }

  private input(hero: SimHero, move: Vec2, aim: Vec2): void {
    this.seq++;
    this.world.enqueueInput(hero.id, { seq: this.seq, move, aim: { x: aim.x, y: aim.y } });
  }
}

/** Bush tile center nearest to `p` within ~1.5 tiles (undefined = no bush there). */
function bushSpotNear(world: World, p: Vec2): Vec2 | undefined {
  const ts = world.map.tileSize;
  const c0 = Math.floor(p.x / ts);
  const r0 = Math.floor(p.y / ts);
  let best: Vec2 | undefined;
  let bestD = Infinity;
  for (let r = r0 - 2; r <= r0 + 2; r++) {
    for (let c = c0 - 2; c <= c0 + 2; c++) {
      const x = (c + 0.5) * ts;
      const y = (r + 0.5) * ts;
      if (world.vision.bushAt(x, y) < 0) continue;
      const d = Math.hypot(x - p.x, y - p.y);
      if (d <= ts * 1.6 && d < bestD) {
        bestD = d;
        best = { x, y };
      }
    }
  }
  return best;
}

function xy(p: Vec2): [number, number] {
  return [p.x, p.y];
}

function edge(a: SimUnit, b: SimUnit): number {
  return Math.hypot(b.x - a.x, b.y - a.y) - a.radius - b.radius;
}

/** Center of `a` to the edge of `b` (castRange convention). */
function centerReach(a: SimUnit, b: SimUnit): number {
  return Math.hypot(b.x - a.x, b.y - a.y) - b.radius;
}

function nearest<T extends SimUnit>(from: SimUnit, list: readonly T[], maxEdge: number): T | undefined {
  let best: T | undefined;
  let bestD = Infinity;
  for (const u of list) {
    const d = edge(from, u);
    if (d <= maxEdge && d < bestD) {
      bestD = d;
      best = u;
    }
  }
  return best;
}

/** Step 0: every bot thinks once. */
export function botSystem(world: World): void {
  if (world.bots.size === 0) return;
  const plan = teamPlanners(world);
  plan.blue.update();
  plan.red.update();
  for (const b of world.bots.values()) b.think();
}

