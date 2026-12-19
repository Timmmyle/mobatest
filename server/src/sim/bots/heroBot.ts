/*
 * Server-side hero bot (T6.1, reduced). A bot is a normal SimHero whose commands come from this
 * brain instead of a client: every tick (step 0, before the input system) it calls the same
 * World.enqueueInput / enqueueAttack / enqueueStopAttack / enqueueCast / enqueueLevelSkill a player's
 * messages go through, so speed, range, cooldown and level rules are enforced by the sim as usual.
 *
 * Behaviour:
 *  - lane: MapDef.lanes[spawnIndex % lanes] unless given (splits the team over the two lanes);
 *    navigation follows [fountain, ...lane waypoints] (bots/nav.ts), side-steps when stuck;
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
 *    with full slots it sells its cheapest non-boots item for one costing ≥ BOT_UPGRADE_RATIO × as much.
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
  BOT_CHANNEL_AIM_RANGE,
  SIDESTEP_MS,
  STUCK_CHECK_MS,
  STUCK_MIN_MOVE,
} from '../tuning';
import type { SimHero, SimNpc, SimUnit } from '../types';
import { canMove, isHero, isTargetableBy } from '../units';
import type { World } from '../World';
import { canRecall } from '../systems/recall';
import { buyBlocker, canShop, sellRefund } from '../systems/shop';
import { makePath, pointAt, project, steerToward, type NavPath } from './nav';

export interface BotOptions {
  /** Lane to play (default: by team spawn index). */
  lane?: LaneId;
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
  readonly lane: LaneId;
  readonly path: NavPath;
  mode: 'lane' | 'retreat' = 'lane';
  /** Counters (tests / headless stats). */
  readonly stats = { casts: 0, levelUps: 0, retreats: 0, attacks: 0, recalls: 0, buys: 0, sells: 0 };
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

  constructor(world: World, heroId: string, opts: BotOptions = {}) {
    this.world = world;
    this.heroId = heroId;
    this.rng = new Rng((world.seed ^ hashId(heroId)) >>> 0);
    const hero = world.heroes.get(heroId)!;
    // taking over a player's hero (disconnect): continue its input sequence (older seqs are stale)
    this.seq = hero.lastQueuedSeq;
    const lanes = world.map.lanes;
    const lane = (opts.lane && lanes.find((l) => l.id === opts.lane)) || lanes[hero.spawnIndex % Math.max(1, lanes.length)];
    this.lane = lane?.id ?? 'top';
    const base = world.map.bases[hero.team];
    this.path = makePath([base.fountain, ...(lane?.waypoints[hero.team] ?? [])]);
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
      return;
    }
    const hpPct = hero.hp / Math.max(1, hero.stats.maxHp);
    if (this.mode === 'lane' && hpPct < BOT_RETREAT_HP) {
      this.mode = 'retreat';
      this.stats.retreats++;
    } else if (this.mode === 'retreat' && hpPct >= BOT_RESUME_HP) this.mode = 'lane';

    // channel with live aim (Rex 3): stand still and keep the cursor on the nearest enemy hero.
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
      this.retreat(hero);
      return;
    }
    const now = world.timeMs;
    for (const n of world.npcs.values()) {
      if (n.structure && !n.dead && n.team !== hero.team && n.targetId === hero.id) this.towerFleeUntil = now + 1500;
    }
    const danger = this.dangerousTowers(hero);
    const myS = project(this.path, hero.x, hero.y).s;
    if (now < this.towerFleeUntil || this.inDanger(danger, hero.x, hero.y, hero.radius)) {
      this.stopAttack(hero);
      this.moveTo(hero, this.safeCap(danger, hero, myS) - 60, 30);
      return;
    }
    const target = this.chooseTarget(hero, danger);
    if (target) {
      this.attack(hero, target);
      this.castSkills(hero, target);
      this.input(hero, { x: 0, y: 0 }, target);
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
    for (const h of this.world.heroes.values()) if (h.team !== hero.team && isTargetableBy(hero.team, h)) out.push(h);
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
      if (this.inDanger(danger, u.x, u.y, hero.radius + range * 0.5)) continue;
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

  /** Progress the bot wants to hold on its lane. */
  private desiredProgress(hero: SimHero): number {
    const world = this.world;
    let front = -1;
    for (const n of world.npcs.values()) {
      const info = n.minion;
      if (!info || n.dead || n.team !== hero.team || info.lane !== this.lane) continue;
      const pr = project(this.path, n.x, n.y);
      if (pr.dist < 400 && pr.s > front) front = pr.s;
    }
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
        if (plan.mobility === 'toward' && !plan.offensive && skill.targeting !== 'unit') {
          const home = steerToward(this.path, hero.x, hero.y, 0, 30) ?? f;
          this.cast(hero, slot, home);
          break;
        }
      }
    }
    if (Math.hypot(hero.x - f.x, hero.y - f.y) <= FOUNTAIN_RADIUS * 0.6) {
      this.input(hero, { x: 0, y: 0 }, f);
      return;
    }
    const pr = project(this.path, hero.x, hero.y);
    const p = pr.s <= 30 ? f : steerToward(this.path, hero.x, hero.y, 0, 30) ?? f;
    this.walk(hero, p);
  }

  /** Walks along the lane path to progress `goal` (stands still within `tolerance`). */
  private moveTo(hero: SimHero, goal: number, tolerance: number): void {
    const p = steerToward(this.path, hero.x, hero.y, goal, tolerance);
    if (!p) {
      this.stuckAt = -1;
      this.input(hero, { x: 0, y: 0 }, pointAt(this.path, goal + 200));
      return;
    }
    this.walk(hero, p);
  }

  /** WASD toward a point, with a side-step when stuck on something. */
  private walk(hero: SimHero, p: Vec2): void {
    const now = this.world.timeMs;
    let dx = p.x - hero.x;
    let dy = p.y - hero.y;
    const d = Math.hypot(dx, dy);
    if (d < 4) {
      this.input(hero, { x: 0, y: 0 }, p);
      return;
    }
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
  for (const b of world.bots.values()) b.think();
}

