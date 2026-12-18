/*
 * Authoritative match simulation. Pure TypeScript: no Colyseus, no timers, no Date.now().
 * The room calls step() every TICK_MS and copies the result into the schema.
 * System order: docs/ARCHITECTURE.md §4 (only implemented systems run).
 */
import {
  TICK_MS,
  buildCollisionGrid,
  findFreeSpot,
  heroStatsAtLevel,
  type CollisionGrid,
  type HeroClass,
  type HeroDef,
  type MapDef,
  type Team,
  type Vec2,
} from '@rift/shared';
import { Rng } from './rng';
import { combatSystem } from './systems/combat';
import { damageSystem } from './systems/damage';
import { economySystem } from './systems/economy';
import { enqueueAttack, enqueueInput, enqueueStopAttack, inputSystem, type EnqueueResult } from './systems/input';
import { movementSystem } from './systems/movement';
import { projectileSystem } from './systems/projectiles';
import { BASIC_PROJECTILE_SPEED, RANGED_ATTACK_MIN_RANGE } from './tuning';
import type { AttackProfile, PendingDamage, SimEvent, SimHero, SimProjectile } from './types';

export interface WorldOptions {
  map: MapDef;
  seed?: number;
  /** Hero definitions by id. Unknown / missing ids use the class stats (AddHeroOptions.heroClass). */
  heroDefs?: Readonly<Record<string, HeroDef>>;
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
  /** Damage queued this tick, applied by the damage system. */
  readonly pendingDamage: PendingDamage[] = [];
  /** Events produced since the last drainEvents(). */
  private events: SimEvent[] = [];
  private nextEntityId = 1;
  /** Duration of the last step() in ms (performance monitoring; not used by game logic). */
  lastStepMs = 0;

  constructor(options: WorldOptions) {
    this.map = options.map;
    this.grid = buildCollisionGrid(options.map);
    this.seed = options.seed ?? 1;
    this.rng = new Rng(this.seed);
    this.heroDefs = options.heroDefs ?? {};
    this.widthPx = this.map.cols * this.map.tileSize;
    this.heightPx = this.map.rows * this.map.tileSize;
  }

  addHero(opts: AddHeroOptions): SimHero {
    if (this.heroes.has(opts.id)) throw new Error(`hero ${opts.id} already exists`);
    const def = opts.heroId ? this.heroDefs[opts.heroId] : undefined;
    const heroClass = def?.heroClass ?? (isHeroClass(opts.heroClass) ? opts.heroClass : DEFAULT_HERO_CLASS);
    const stats = heroStatsAtLevel(heroClass, 1, def?.statOverrides, def?.growthOverrides);
    const radius = def?.collisionRadius ?? DEFAULT_HERO_RADIUS;
    const attack: AttackProfile = {
      ranged: def ? def.basicAttack.type === 'ranged' : stats.attackRange >= RANGED_ATTACK_MIN_RANGE,
      projectileSpeed: def?.basicAttack.projectileSpeed ?? BASIC_PROJECTILE_SPEED,
      ...(def ? { windupMs: def.basicAttack.windupMs } : {}),
      fx: `basic_${heroClass}`,
    };
    const hero: SimHero = {
      id: opts.id,
      team: opts.team,
      defId: def ? def.id : `dev-${heroClass}`,
      heroClass,
      name: opts.name ?? opts.id,
      spawnIndex: this.freeSpawnIndex(opts.team),
      x: 0,
      y: 0,
      facing: this.spawnFacing(opts.team),
      radius,
      level: 1,
      stats,
      hp: stats.maxHp,
      dead: false,
      move: { x: 0, y: 0 },
      aim: { x: 0, y: 0 },
      lastQueuedSeq: 0,
      lastInputSeq: 0,
      inputQueue: [],
      commandQueue: [],
      moveBudgetMs: 0,
      pendingMoves: [],
      movedByInput: false,
      attack,
      attackTargetId: '',
      chasing: false,
      attackReadyAt: 0,
      windupStart: -1,
      windupEndsAt: 0,
      attackingAt: 0,
      respawnAt: 0,
      kills: 0,
      deaths: 0,
      assists: 0,
      damagedBy: new Map(),
    };
    const p = this.spawnPoint(hero.team, hero.spawnIndex, radius);
    hero.x = p.x;
    hero.y = p.y;
    hero.aim = { x: p.x, y: p.y };
    this.heroes.set(hero.id, hero);
    return hero;
  }

  removeHero(id: string): void {
    this.heroes.delete(id);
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

  /** Advances the match by one TICK_MS. */
  step(): void {
    const t0 = performance.now();
    // 1 input (+ attack commands)
    inputSystem(this);
    // 2 status, 3 stats, 4 ai, 5 skills: M3+
    // 6 movement (WASD, auto-approach, soft hero separation)
    movementSystem(this);
    // 7 combat (basic attacks)
    combatSystem(this);
    // 8 projectiles
    projectileSystem(this);
    // 9 zones: M3
    // 10 damage + 11 death
    damageSystem(this);
    // 12 economy (respawn, fountain)
    economySystem(this);
    // 13..15: M4+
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
