/*
 * Authoritative match simulation. Pure TypeScript: no Colyseus, no timers, no Date.now().
 * The room calls step() every TICK_MS and copies the result into the schema.
 * System order: docs/ARCHITECTURE.md §4 (only implemented systems run).
 */
import {
  ITEM_SLOTS,
  JUNGLE_CAMPS,
  MAX_LEVEL,
  MINION_FIRST_WAVE_MS,
  START_GOLD,
  XP_TABLE,
  type JungleCampDef,
  TICK_MS,
  buildCollisionGrid,
  findFreeSpot,
  heroStatsAtLevel,
  skillPointsAtLevel,
  type CollisionGrid,
  type HeroClass,
  type HeroDef,
  type MapDef,
  type Team,
  type Vec2,
} from '@rift/shared';
import type { CircleObstacle } from './obstacles';
import { Rng } from './rng';
import { skillsSystem } from './skills/cast';
import { buildHeroHooks } from './skills/hooks';
import { cancelMotion } from './skills/motion';
import { clearAttack, combatSystem } from './systems/combat';
import { damageSystem } from './systems/damage';
import { economySystem } from './systems/economy';
import { jungleAiSystem, jungleSpawnSystem, setupCamps } from './systems/jungle';
import { minionAiSystem, minionSpawnSystem } from './systems/minions';
import { HeroBot, botSystem, type BotOptions } from './bots/heroBot';
import { spawnStructures, structureSystem } from './systems/structures';
import {
  enqueueAttack,
  enqueueCast,
  enqueueInput,
  enqueueLevelSkill,
  enqueueRecall,
  enqueueStopAttack,
  inputSystem,
  type EnqueueResult,
} from './systems/input';
import { movementSystem } from './systems/movement';
import { enqueueBuy, enqueueSell } from './systems/shop';
import { projectileSystem } from './systems/projectiles';
import { statsSystem } from './systems/stats';
import { statusSystem } from './systems/status';
import { summonSystem } from './systems/summons';
import { VisionState, visionSystem } from './systems/vision';
import { zoneSystem } from './systems/zones';
import { BASIC_PROJECTILE_SPEED, BONUS_SKILL_POINTS, RANGED_ATTACK_MIN_RANGE } from './tuning';
import type {
  AttackProfile,
  PendingDamage,
  SimEvent,
  SimCamp,
  SimHero,
  SimNpc,
  SimProjectile,
  SimScript,
  SimSkillShot,
  SimSummon,
  SimUnit,
  SimZone,
} from './types';
import { newUnitFields } from './units';

export interface WorldOptions {
  map: MapDef;
  seed?: number;
  /** Hero definitions by id. Unknown / missing ids use the class stats (AddHeroOptions.heroClass). */
  heroDefs?: Readonly<Record<string, HeroDef>>;
  /**
   * Spawn towers + nexus from the map (M4). Default: only when the map has towers
   * (fixture maps without towers stay empty sandboxes).
   */
  structures?: boolean;
  /** Jungle camp definitions by campDefId (default JUNGLE_CAMPS). Pass {} to disable the jungle. */
  campDefs?: Readonly<Record<string, JungleCampDef>>;
  /**
   * Lane minion waves (M5). true = both teams, a team list = only those teams (tests), false = none.
   * Default: on when structures are spawned and the map has lanes.
   */
  minions?: boolean | readonly Team[];
}

export interface AddHeroOptions {
  id: string;
  team: Team;
  heroId?: string;
  name?: string;
  /** Class used when `heroId` has no HeroDef (dev / before content lands). Default DEFAULT_HERO_CLASS. */
  heroClass?: HeroClass;
}

/** Stats used when the hero id has no HeroDef yet (before content lands). */
export const DEFAULT_HERO_CLASS: HeroClass = 'fighter';
export const DEFAULT_HERO_RADIUS = 22;
export const HERO_CLASSES: readonly HeroClass[] = ['tank', 'fighter', 'assassin', 'mage', 'marksman'];

export function isHeroClass(v: unknown): v is HeroClass {
  return typeof v === 'string' && (HERO_CLASSES as readonly string[]).includes(v);
}

export class World {
  readonly map: MapDef;
  readonly grid: CollisionGrid;
  readonly rng: Rng;
  readonly seed: number;
  readonly widthPx: number;
  readonly heightPx: number;
  private readonly heroDefs: Readonly<Record<string, HeroDef>>;

  /** Match time in ms (start of the tick being simulated while step() runs). */
  timeMs = 0;
  tick = 0;
  /** Insertion-ordered → iteration order is deterministic. */
  readonly heroes = new Map<string, SimHero>();
  readonly projectiles = new Map<string, SimProjectile>();
  /** Summoned units (T3.1). Later: minions, monsters. */
  readonly summons = new Map<string, SimSummon>();
  /** Skill projectiles in flight (T3.1). */
  readonly skillShots = new Map<string, SimSkillShot>();
  /** Persistent skill zones (T3.1). */
  readonly zones = new Map<string, SimZone>();
  /** Towers, nexus, monsters (M4), lane minions (M5). Later: herald. */
  readonly npcs = new Map<string, SimNpc>();
  /** Jungle camps (M4). */
  readonly camps: SimCamp[] = [];
  /** Minion waves (M5): teams that spawn waves (empty = disabled), next wave time, waves spawned. */
  minionTeams: readonly Team[];
  /** Practice mode (sim/practice.ts): free shop for the player, no XP. */
  practice = false;
  nextWaveAt = MINION_FIRST_WAVE_MS;
  waveCount = 0;
  /** Server-side hero bots by hero id (they send commands through the same enqueue* API as players). */
  readonly bots = new Map<string, HeroBot>();
  /** Living structures as circles that block movement (rebuilt when one falls). */
  obstacles: CircleObstacle[] = [];
  /** 'playing' until a nexus falls (then 'ended': step() does nothing). */
  phase: 'playing' | 'ended' = 'playing';
  winner: Team | '' = '';
  /** (attacker, victim) enemy-hero damage pairs of the last damage step (tower aggro). */
  heroHits: { attackerId: string; victimId: string }[] = [];
  /** Paused skill scripts (delay / dash / channel). */
  scripts: SimScript[] = [];
  /** Damage queued this tick, applied by the damage system. */
  readonly pendingDamage: PendingDamage[] = [];
  /** Events produced since the last drainEvents(). */
  private events: SimEvent[] = [];
  private nextEntityId = 1;
  private castSeq = 1;
  private scriptSeq = 1;
  private warned = new Set<string>();
  /** Duration of the last step() in ms (performance monitoring; not used by game logic). */
  lastStepMs = 0;
  /** Duration of the two vision updates (start of tick for the AI + system 14) in the last step() (ms, monitoring). */
  lastVisionMs = 0;
  /** Fog of war / bushes: what each team sees. Read by the room (client filter) and by every AI / attack / cast target check. */
  readonly vision: VisionState;

  constructor(options: WorldOptions) {
    this.map = options.map;
    this.grid = buildCollisionGrid(options.map);
    this.seed = options.seed ?? 1;
    this.rng = new Rng(this.seed);
    this.heroDefs = options.heroDefs ?? {};
    this.widthPx = this.map.cols * this.map.tileSize;
    this.heightPx = this.map.rows * this.map.tileSize;
    const structures = options.structures ?? this.map.towers.length > 0;
    if (structures) spawnStructures(this);
    setupCamps(this, options.campDefs ?? JUNGLE_CAMPS);
    const m = options.minions ?? (structures && this.map.lanes.length > 0);
    this.minionTeams = m === true ? ['blue', 'red'] : m === false ? [] : [...m];
    this.vision = new VisionState(this.map);
    this.vision.update(this);
  }

  /** Recomputes vision now (the room calls it when a client joins between two ticks). */
  updateVision(): void {
    this.vision.update(this);
  }

  addHero(opts: AddHeroOptions): SimHero {
    if (this.heroes.has(opts.id)) throw new Error(`hero ${opts.id} already exists`);
    const def = opts.heroId ? this.heroDefs[opts.heroId] : undefined;
    const heroClass = def?.heroClass ?? (isHeroClass(opts.heroClass) ? opts.heroClass : DEFAULT_HERO_CLASS);
    const stats = heroStatsAtLevel(heroClass, 1, def?.statOverrides, def?.growthOverrides);
    const level = 1;
    const radius = def?.collisionRadius ?? DEFAULT_HERO_RADIUS;
    const attack: AttackProfile = {
      ranged: def ? def.basicAttack.type === 'ranged' : stats.attackRange >= RANGED_ATTACK_MIN_RANGE,
      projectileSpeed: def?.basicAttack.projectileSpeed ?? BASIC_PROJECTILE_SPEED,
      ...(def ? { windupMs: def.basicAttack.windupMs } : {}),
      fx: `basic_${heroClass}`,
    };
    const hero: SimHero = {
      ...newUnitFields(),
      id: opts.id,
      kind: 'hero',
      team: opts.team,
      def: def ?? null,
      defId: def ? def.id : `dev-${heroClass}`,
      heroClass,
      name: opts.name ?? opts.id,
      spawnIndex: this.freeSpawnIndex(opts.team),
      x: 0,
      y: 0,
      facing: this.spawnFacing(opts.team),
      radius,
      level,
      stats,
      baseStats: stats,
      hp: stats.maxHp,
      dead: false,
      move: { x: 0, y: 0 },
      aim: { x: 0, y: 0 },
      lastQueuedSeq: 0,
      lastInputSeq: 0,
      inputQueue: [],
      commandQueue: [],
      castQueue: [],
      moveBudgetMs: 0,
      pendingMoves: [],
      movedByInput: false,
      pressedMove: false,
      attack,
      attackTargetId: '',
      chasing: false,
      lastAttackCmdAt: -1e9,
      attackReadyAt: 0,
      windupStart: -1,
      windupEndsAt: 0,
      attackingAt: 0,
      xp: 0,
      gold: START_GOLD,
      skillRanks: [0, 0, 0],
      skillPoints: skillPointsAtLevel(level) + BONUS_SKILL_POINTS,
      cooldownEnds: [0, 0, 0],
      casting: null,
      channel: null,
      mageTraitCastId: -1,
      respawnAt: 0,
      kills: 0,
      deaths: 0,
      assists: 0,
      multiKills: 0,
      lastKillAt: -Infinity,
      damagedBy: new Map(),
      cs: 0,
      items: Array.from({ length: ITEM_SLOTS }, () => ''),
      recall: null,
    };
    const p = this.spawnPoint(hero.team, hero.spawnIndex, radius);
    hero.x = p.x;
    hero.y = p.y;
    hero.aim = { x: p.x, y: p.y };
    hero.hooks = buildHeroHooks(hero);
    this.heroes.set(hero.id, hero);
    return hero;
  }

  get minionsEnabled(): boolean {
    return this.minionTeams.length > 0;
  }

  /** Practice mode: starts waves for both teams (first one right away) or stops them and clears the lanes. */
  setMinions(on: boolean): void {
    if (on === this.minionsEnabled) return;
    this.minionTeams = on ? ['blue', 'red'] : [];
    if (on) this.nextWaveAt = this.timeMs;
    else for (const n of [...this.npcs.values()]) if (n.minion) this.npcs.delete(n.id);
  }

  /**
   * Hands a hero back to its player (reconnect): the bot stops, queued bot commands are dropped and
   * the hero stands still until the player's next input.
   */
  releaseBot(heroId: string): void {
    if (!this.bots.delete(heroId)) return;
    const hero = this.heroes.get(heroId);
    if (!hero) return;
    hero.inputQueue.length = 0;
    hero.commandQueue.length = 0;
    hero.castQueue.length = 0;
    hero.move = { x: 0, y: 0 };
    clearAttack(hero);
  }

  /** Makes an existing hero a server-side bot. */
  addBot(heroId: string, opts: BotOptions = {}): HeroBot {
    const hero = this.heroes.get(heroId);
    if (!hero) throw new Error(`hero ${heroId} not found`);
    const existing = this.bots.get(heroId);
    if (existing) return existing;
    const bot = new HeroBot(this, heroId, opts);
    this.bots.set(heroId, bot);
    return bot;
  }

  removeHero(id: string): void {
    this.bots.delete(id);
    this.heroes.delete(id);
    for (const s of this.summons.values()) if (s.ownerId === id) this.summons.delete(s.id);
  }

  /** Any unit (hero, summon) by id. */
  getUnit(id: string): SimUnit | undefined {
    return this.heroes.get(id) ?? this.summons.get(id) ?? this.npcs.get(id);
  }

  /** Every unit (heroes first, insertion order). Fresh array: safe to mutate the maps while iterating it. */
  allUnits(): SimUnit[] {
    const out: SimUnit[] = [];
    for (const h of this.heroes.values()) out.push(h);
    for (const s of this.summons.values()) out.push(s);
    for (const n of this.npcs.values()) out.push(n);
    return out;
  }

  /** Validates and queues a raw `cast` payload ({ slot, point, targetId? }). */
  enqueueCast(heroId: string, raw: unknown): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    return enqueueCast(this, hero, raw);
  }

  /** Validates and queues a raw `levelSkill` payload ({ slot }). */
  enqueueLevelSkill(heroId: string, raw: unknown): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    return enqueueLevelSkill(hero, raw);
  }

  /** Queues a recall (B) request. */
  enqueueRecall(heroId: string): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    return enqueueRecall(hero);
  }

  /** Validates and queues a raw `buy` payload ({ itemId }); applied by the input system. */
  enqueueBuy(heroId: string, raw: unknown): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    return enqueueBuy(hero, raw);
  }

  /** Validates and queues a raw `sell` payload ({ slot }); applied by the input system. */
  enqueueSell(heroId: string, raw: unknown): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    return enqueueSell(hero, raw);
  }

  // ── dev commands (the room only wires them outside production) ──

  /** Teleports a hero (nearest free spot), cancelling its motion / chase. */
  devTeleport(heroId: string, raw: unknown): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    const m = raw as { x?: unknown; y?: unknown } | null;
    if (!m || typeof m.x !== 'number' || typeof m.y !== 'number' || !Number.isFinite(m.x) || !Number.isFinite(m.y)) return 'invalid';
    const x = Math.min(Math.max(m.x, 0), this.widthPx);
    const y = Math.min(Math.max(m.y, 0), this.heightPx);
    cancelMotion(this, hero);
    const p = findFreeSpot(this.grid, x, y, hero.radius);
    hero.x = p.x;
    hero.y = p.y;
    hero.chasing = false;
    hero.inputQueue.length = 0;
    return 'ok';
  }

  /**
   * Sets a hero's level (1..MAX_LEVEL): base stats, and skill points = earned − spent
   * (earned includes the temporary BONUS_SKILL_POINTS). Ranks above what the level allows are kept.
   */
  devSetLevel(heroId: string, raw: unknown): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    const v = raw && typeof raw === 'object' ? (raw as { level?: unknown }).level : raw;
    if (typeof v !== 'number' || !Number.isFinite(v)) return 'invalid';
    this.setLevel(hero, v);
    return 'ok';
  }

  /**
   * Sets the level: base stats (missing HP kept), skill points = earned − spent.
   * Dev / tests also move XP to the start of that level unless `keepXp` (natural level-up).
   */
  setLevel(hero: SimHero, level: number, opts: { keepXp?: boolean } = {}): void {
    const lv = Math.min(Math.max(Math.floor(level), 1), MAX_LEVEL);
    hero.level = lv;
    if (!opts.keepXp) hero.xp = XP_TABLE[lv - 1] ?? 0;
    const spent = hero.skillRanks[0] + hero.skillRanks[1] + hero.skillRanks[2];
    hero.skillPoints = Math.max(0, skillPointsAtLevel(lv) + BONUS_SKILL_POINTS - spent);
    const base = heroStatsAtLevel(hero.heroClass, lv, hero.def?.statOverrides, hero.def?.growthOverrides);
    const missing = Math.max(0, hero.stats.maxHp - hero.hp);
    // base and current stats change together (not seen as an external override by the stats system)
    hero.baseStats = base;
    hero.stats = base;
    hero.computedStats = base;
    if (!hero.dead) hero.hp = Math.max(1, base.maxHp - missing);
    this.emit({ type: 'levelUp', data: { heroId: hero.id, level: lv } });
  }

  devResetCooldowns(heroId: string): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    hero.cooldownEnds = [0, 0, 0];
    return 'ok';
  }

  nextCastId(): number {
    return this.castSeq++;
  }

  nextScriptId(): number {
    return this.scriptSeq++;
  }

  /** New entity id with a prefix ('p' projectile, 's' skill shot, 'z' zone, 'u' unit). */
  nextEntityIdFor(prefix: string): string {
    return `${prefix}${this.nextEntityId++}`;
  }

  /** Logs a data problem once per message (unknown custom id, missing summon def...). */
  warnOnce(msg: string): void {
    if (this.warned.has(msg)) return;
    this.warned.add(msg);
    console.warn(`[sim] ${msg}`);
  }

  /** Validates and queues a raw input payload from the network. */
  enqueueInput(heroId: string, raw: unknown): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    return enqueueInput(this, hero, raw);
  }

  /** Validates and queues a raw `attack` payload ({ targetId?, point? }). */
  enqueueAttack(heroId: string, raw: unknown): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    return enqueueAttack(this, hero, raw);
  }

  enqueueStopAttack(heroId: string): EnqueueResult {
    const hero = this.heroes.get(heroId);
    if (!hero) return 'unknownHero';
    return enqueueStopAttack(hero);
  }

  /** Spawn point of a team slot, nudged out of walls. */
  spawnPoint(team: Team, index: number, radius: number): Vec2 {
    const spawns = this.map.bases[team].heroSpawns;
    const base = spawns.length > 0 ? spawns[index % spawns.length]! : this.map.bases[team].fountain;
    return findFreeSpot(this.grid, base.x, base.y, radius);
  }

  /** Initial facing: toward the enemy side. */
  spawnFacing(team: Team): number {
    return team === 'blue' ? -Math.PI / 4 : (3 * Math.PI) / 4;
  }

  queueDamage(d: PendingDamage): void {
    this.pendingDamage.push(d);
  }

  addProjectile(p: Omit<SimProjectile, 'id' | 'done'>): SimProjectile {
    const proj: SimProjectile = { ...p, id: `p${this.nextEntityId++}`, done: false };
    this.projectiles.set(proj.id, proj);
    return proj;
  }

  emit(e: SimEvent): void {
    this.events.push(e);
  }

  /** Returns and clears the events produced since the last call (the room broadcasts them). */
  drainEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /** Rebuilds the movement obstacles from living structures. */
  rebuildObstacles(): void {
    const out: CircleObstacle[] = [];
    for (const n of this.npcs.values()) if (n.structure && !n.dead) out.push({ x: n.x, y: n.y, r: n.radius });
    this.obstacles = out;
  }

  /** Ends the match (nexus destroyed). */
  endMatch(winner: Team): void {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.winner = winner;
    this.emit({ type: 'gameOver', data: { winner, durationMs: this.timeMs } });
  }

  /** Advances the match by one TICK_MS. Does nothing once the match ended. */
  step(): void {
    if (this.phase === 'ended') return;
    const t0 = performance.now();
    // vision for the AI of this tick (bots, minions, towers, summons, monsters, attack / cast checks):
    // positions may have changed since the last step (joins, tests, room edits), so recompute here too.
    this.vision.update(this);
    const tvStart = performance.now() - t0;
    // 0 bots: think and queue commands like a client would (consumed by the input system below)
    botSystem(this);
    // 1 input (+ attack / stopAttack / levelSkill / recall / buy / sell commands)
    inputSystem(this);
    // 2 status (expiry, dots, marks, terrain flags, onTick hooks, taunt)
    statusSystem(this);
    // 3 stats (base + buffs + statMods + auras + traits, slow)
    statsSystem(this);
    // 4 ai (summons, minions, structures: protection + tower shots, jungle monsters).
    // Minions run before structures: both read heroHits of the last damage step, structures clear it.
    summonSystem(this);
    minionAiSystem(this);
    structureSystem(this);
    jungleAiSystem(this);
    // 5 skills (casts, cast time, channels, paused scripts)
    skillsSystem(this);
    // 6 movement (motions, WASD, auto-approach, soft hero separation)
    movementSystem(this);
    // 7 combat (basic attacks)
    combatSystem(this);
    // 8 projectiles (basic + skill)
    projectileSystem(this);
    // 9 zones
    zoneSystem(this);
    // 10 damage + 11 death
    damageSystem(this);
    // 12 economy (passive gold, recall cancel / completion, respawn, fountain)
    economySystem(this);
    // 13 spawners (jungle camps, minion waves)
    jungleSpawnSystem(this);
    minionSpawnSystem(this);
    // 14 vision (fog of war, bushes: what each team may receive, and what AI may target next tick). 15 victory: endMatch() is called
    // when a nexus dies (step 11).
    const tv = performance.now();
    visionSystem(this);
    this.lastVisionMs = performance.now() - tv + tvStart;
    this.tick++;
    this.timeMs += TICK_MS;
    this.lastStepMs = performance.now() - t0;
  }

  private freeSpawnIndex(team: Team): number {
    const used = new Set<number>();
    for (const h of this.heroes.values()) if (h.team === team) used.add(h.spawnIndex);
    let i = 0;
    while (used.has(i)) i++;
    return i;
  }
}
