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
import { enqueueInput, inputSystem, type EnqueueResult } from './systems/input';
import { movementSystem } from './systems/movement';
import type { SimHero } from './types';

export interface WorldOptions {
  map: MapDef;
  seed?: number;
  /** Hero definitions by id. Unknown / missing ids use DEFAULT_HERO_CLASS stats. */
  heroDefs?: Readonly<Record<string, HeroDef>>;
}

export interface AddHeroOptions {
  id: string;
  team: Team;
  heroId?: string;
  name?: string;
}

/** Stats used when the hero id has no HeroDef yet (before content lands). */
export const DEFAULT_HERO_CLASS: HeroClass = 'fighter';
export const DEFAULT_HERO_RADIUS = 22;

export class World {
  readonly map: MapDef;
  readonly grid: CollisionGrid;
  readonly rng: Rng;
  readonly seed: number;
  readonly widthPx: number;
  readonly heightPx: number;
  private readonly heroDefs: Readonly<Record<string, HeroDef>>;

  /** Match time in ms. */
  timeMs = 0;
  tick = 0;
  /** Insertion-ordered → iteration order is deterministic. */
  readonly heroes = new Map<string, SimHero>();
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
    const heroClass = def?.heroClass ?? DEFAULT_HERO_CLASS;
    const stats = heroStatsAtLevel(heroClass, 1, def?.statOverrides, def?.growthOverrides);
    const radius = def?.collisionRadius ?? DEFAULT_HERO_RADIUS;
    const hero: SimHero = {
      id: opts.id,
      team: opts.team,
      defId: opts.heroId ?? '',
      heroClass,
      name: opts.name ?? opts.id,
      spawnIndex: this.freeSpawnIndex(opts.team),
      x: 0,
      y: 0,
      facing: opts.team === 'blue' ? -Math.PI / 4 : (3 * Math.PI) / 4,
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
      moveBudgetMs: 0,
      pendingMoves: [],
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

  /** Spawn point of a team slot, nudged out of walls. */
  spawnPoint(team: Team, index: number, radius: number): Vec2 {
    const spawns = this.map.bases[team].heroSpawns;
    const base = spawns.length > 0 ? spawns[index % spawns.length]! : this.map.bases[team].fountain;
    return findFreeSpot(this.grid, base.x, base.y, radius);
  }

  /** Advances the match by one TICK_MS. */
  step(): void {
    const t0 = performance.now();
    // 1 input
    inputSystem(this);
    // 2 status, 3 stats, 4 ai, 5 skills: M2+
    // 6 movement
    movementSystem(this);
    // 7..15: M2+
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
