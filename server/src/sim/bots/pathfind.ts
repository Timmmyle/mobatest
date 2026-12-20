/*
 * Grid pathfinding for bots (jungle walls, rocks, structures).
 *
 * NavGrid (one per World, cached): the tile collision grid plus living structures (tiles whose centre
 * is inside a structure circle + NAV_OBSTACLE_PAD are blocked; rebuilt when World.obstacles changes).
 * Tiles next to a wall cost more (paths keep to the middle of corridors), and per team, tiles inside
 * the range of an armed enemy structure cost more (paths go around enemy towers when they can).
 *
 * findPath: 8-neighbour A* on tiles (no corner cutting, octile heuristic × HEURISTIC_WEIGHT, binary heap on typed arrays
 * reused between searches), then string pulling: consecutive points are merged while the straight
 * segment between them is clear for a circle of the unit's radius (lineClear). Deterministic.
 *
 * NavFollower (one per bot): walks toward a goal. Straight line when it is clear (checked at most
 * every NAV_LOS_RECHECK_MS), otherwise a cached path, re-planned when the goal moves, the path gets
 * old, or the bot reports being stuck. Each bot plans rarely (≈ every few seconds at most), and the
 * World allows NAV_SEARCHES_PER_TICK searches per tick (a bot over budget walks straight one more tick).
 */
import { circleHitsWall, type Team, type Vec2 } from '@rift/shared';
import type { CircleObstacle } from '../obstacles';
import type { World } from '../World';

/** Extra padding around structure circles when blocking nav tiles (≥ the biggest hero radius). */
const NAV_OBSTACLE_PAD = 32;
/** Step cost multiplier bonus for a tile touching a wall (8-neighbourhood) / two tiles from one. */
const WALL_NEAR_COST = 1.5;
const WALL_NEAR2_COST = 0.3;
/** Extra cost per tile inside an armed enemy structure's range (+ margin). */
const TOWER_AVOID_COST = 25;
const TOWER_AVOID_MARGIN = 120;
/** String pulling looks at most this many raw points ahead from an anchor. */
const SMOOTH_LOOKAHEAD = 18;
/** Weighted A*: paths at most this factor longer than optimal, fewer nodes expanded. */
const HEURISTIC_WEIGHT = 1.2;
/** NavFollower tuning. */
const NAV_LOS_RECHECK_MS = 250;
const NAV_REPLAN_MS = 4000;
const NAV_GOAL_MOVED = 72;
const NAV_POINT_REACH = 26;
/** At most this many path searches per tick for the whole World (others wait a tick). */
const NAV_SEARCHES_PER_TICK = 2;

const SQRT2 = Math.SQRT2;
const DC = [1, -1, 0, 0, 1, 1, -1, -1];
const DR = [0, 0, 1, -1, 1, -1, 1, -1];

export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  readonly tile: number;
  /** 1 = wall or structure. */
  readonly blocked: Uint8Array;
  /** Step cost multiplier bonus near walls. */
  private readonly near: Float32Array;
  /** Per team: extra cost inside enemy structure ranges. */
  private readonly avoid: Record<Team, Float32Array>;
  private obstaclesRef: readonly CircleObstacle[] | null = null;
  // A* buffers (reused)
  private readonly g: Float64Array;
  private readonly f: Float64Array;
  private readonly parent: Int32Array;
  private readonly seen: Uint32Array;
  private readonly closed: Uint32Array;
  private readonly heap: Int32Array;
  private heapSize = 0;
  private gen = 0;
  /** Counters (tests / perf). */
  searches = 0;
  expanded = 0;
  private budgetTick = -1;
  private budgetUsed = 0;

  /** Takes one path search from this tick's budget (NAV_SEARCHES_PER_TICK); false = try next tick. */
  takeSearch(): boolean {
    if (this.world.tick !== this.budgetTick) {
      this.budgetTick = this.world.tick;
      this.budgetUsed = 0;
    }
    if (this.budgetUsed >= NAV_SEARCHES_PER_TICK) return false;
    this.budgetUsed++;
    return true;
  }

  constructor(private readonly world: World) {
    const g = world.grid;
    this.cols = g.cols;
    this.rows = g.rows;
    this.tile = g.tileSize;
    const n = g.cols * g.rows;
    this.blocked = new Uint8Array(n);
    this.near = new Float32Array(n);
    this.avoid = { blue: new Float32Array(n), red: new Float32Array(n) };
    this.g = new Float64Array(n);
    this.f = new Float64Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.heap = new Int32Array(n * 8 + 8);
    // wall proximity (walls only: structures do not make corridors narrow)
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        if (g.blocked[i]) continue;
        let d = 3;
        for (let rr = r - 2; rr <= r + 2; rr++) {
          for (let cc = c - 2; cc <= c + 2; cc++) {
            if (!this.wallAt(cc, rr)) continue;
            d = Math.min(d, Math.max(Math.abs(cc - c), Math.abs(rr - r)));
          }
        }
        this.near[i] = d === 1 ? WALL_NEAR_COST : d === 2 ? WALL_NEAR2_COST : 0;
      }
    }
    this.sync();
  }

  private wallAt(c: number, r: number): boolean {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return true;
    return this.world.grid.blocked[r * this.cols + c] === 1;
  }

  /** Refreshes structure blocking / avoidance when the living structures changed. */
  sync(): void {
    const world = this.world;
    if (world.obstacles === this.obstaclesRef) return;
    this.obstaclesRef = world.obstacles;
    this.blocked.set(world.grid.blocked);
    this.avoid.blue.fill(0);
    this.avoid.red.fill(0);
    for (const o of world.obstacles) {
      const rad = o.r + NAV_OBSTACLE_PAD;
      this.forTilesNear(o.x, o.y, rad, (i) => (this.blocked[i] = 1));
    }
    for (const n of world.npcs.values()) {
      const s = n.structure;
      if (!s || n.dead || s.damage <= 0 || n.team === 'neutral') continue;
      const victim: Team = n.team === 'blue' ? 'red' : 'blue';
      const layer = this.avoid[victim];
      this.forTilesNear(n.x, n.y, s.range + n.radius + TOWER_AVOID_MARGIN, (i) => (layer[i] = TOWER_AVOID_COST));
    }
  }

  private forTilesNear(x: number, y: number, rad: number, fn: (i: number) => void): void {
    const ts = this.tile;
    const c0 = Math.max(0, Math.floor((x - rad) / ts));
    const c1 = Math.min(this.cols - 1, Math.floor((x + rad) / ts));
    const r0 = Math.max(0, Math.floor((y - rad) / ts));
    const r1 = Math.min(this.rows - 1, Math.floor((y + rad) / ts));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const cx = (c + 0.5) * ts;
        const cy = (r + 0.5) * ts;
        if (Math.hypot(cx - x, cy - y) <= rad) fn(r * this.cols + c);
      }
    }
  }

  tileOf(p: Vec2): number {
    const c = Math.min(this.cols - 1, Math.max(0, Math.floor(p.x / this.tile)));
    const r = Math.min(this.rows - 1, Math.max(0, Math.floor(p.y / this.tile)));
    return r * this.cols + c;
  }

  centerOf(i: number): Vec2 {
    const c = i % this.cols;
    const r = (i - c) / this.cols;
    return { x: (c + 0.5) * this.tile, y: (r + 0.5) * this.tile };
  }

  /** Nearest free tile to tile `i` (rings up to `maxRing`), or -1. */
  nearestFree(i: number, maxRing = 6): number {
    if (!this.blocked[i]) return i;
    const c0 = i % this.cols;
    const r0 = (i - c0) / this.cols;
    for (let ring = 1; ring <= maxRing; ring++) {
      let best = -1;
      let bestD = Infinity;
      for (let r = r0 - ring; r <= r0 + ring; r++) {
        for (let c = c0 - ring; c <= c0 + ring; c++) {
          if (Math.max(Math.abs(c - c0), Math.abs(r - r0)) !== ring) continue;
          if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
          const j = r * this.cols + c;
          if (this.blocked[j]) continue;
          const d = (c - c0) * (c - c0) + (r - r0) * (r - r0);
          if (d < bestD) {
            bestD = d;
            best = j;
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** Is the straight segment a → b clear for a circle of `radius` (walls + structures; `a` itself excluded)? */
  lineClear(a: Vec2, b: Vec2, radius: number): boolean {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return true;
    const step = Math.max(8, radius * 0.6);
    const n = Math.ceil(len / step);
    const grid = this.world.grid;
    const obs = this.world.obstacles;
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const x = a.x + dx * t;
      const y = a.y + dy * t;
      if (circleHitsWall(grid, x, y, radius)) return false;
      for (const o of obs) {
        const min = o.r + radius;
        const ox = x - o.x;
        const oy = y - o.y;
        if (ox * ox + oy * oy < min * min) {
          // leaving an obstacle we already overlap is fine
          const sx = a.x - o.x;
          const sy = a.y - o.y;
          if (sx * sx + sy * sy < min * min && ox * ox + oy * oy >= sx * sx + sy * sy) continue;
          return false;
        }
      }
    }
    return true;
  }

  /**
   * Smoothed path from `from` to `to` for a circle of `radius` (first point = first waypoint after
   * `from`, last point = `to` or the nearest reachable spot). null when unreachable.
   */
  findPath(from: Vec2, to: Vec2, radius: number, team?: Team): Vec2[] | null {
    this.sync();
    const start = this.nearestFree(this.tileOf(from));
    const goal = this.nearestFree(this.tileOf(to));
    if (start < 0 || goal < 0) return null;
    const raw = this.astar(start, goal, team);
    if (!raw) return null;
    const pts: Vec2[] = raw.map((i) => this.centerOf(i));
    // exact goal when it is a free spot
    const goalExact = !this.blocked[this.tileOf(to)] && !circleHitsWall(this.world.grid, to.x, to.y, radius);
    if (goalExact) pts[pts.length - 1] = { x: to.x, y: to.y };
    return this.smooth(from, pts, radius + 2);
  }

  private smooth(from: Vec2, pts: Vec2[], radius: number): Vec2[] {
    const out: Vec2[] = [];
    let anchor = from;
    let i = 0;
    while (i < pts.length) {
      let j = i;
      const limit = Math.min(pts.length - 1, i + SMOOTH_LOOKAHEAD);
      while (j + 1 <= limit && this.lineClear(anchor, pts[j + 1]!, radius)) j++;
      out.push(pts[j]!);
      anchor = pts[j]!;
      i = j + 1;
    }
    return out;
  }

  private astar(start: number, goal: number, team?: Team): number[] | null {
    this.searches++;
    if (start === goal) return [goal];
    this.gen++;
    if (this.gen >= 0xffffffff) {
      this.seen.fill(0);
      this.closed.fill(0);
      this.gen = 1;
    }
    const gen = this.gen;
    const cols = this.cols;
    const gc = goal % cols;
    const gr = (goal - gc) / cols;
    const avoid = team ? this.avoid[team] : null;
    const h = (i: number): number => {
      const c = i % cols;
      const dx = Math.abs(c - gc);
      const dy = Math.abs((i - c) / cols - gr);
      return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
    };
    this.heapSize = 0;
    this.g[start] = 0;
    this.f[start] = HEURISTIC_WEIGHT * h(start);
    this.parent[start] = -1;
    this.seen[start] = gen;
    this.push(start);
    while (this.heapSize > 0) {
      const cur = this.pop();
      if (this.closed[cur] === gen) continue;
      this.closed[cur] = gen;
      this.expanded++;
      if (cur === goal) {
        const out: number[] = [];
        for (let i = goal; i !== start; i = this.parent[i]!) out.push(i);
        out.reverse();
        return out;
      }
      const c = cur % cols;
      const r = (cur - c) / cols;
      for (let k = 0; k < 8; k++) {
        const nc = c + DC[k]!;
        const nr = r + DR[k]!;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= this.rows) continue;
        const ni = nr * cols + nc;
        if (this.blocked[ni] || this.closed[ni] === gen) continue;
        let step = 1;
        if (k >= 4) {
          // diagonal: both orthogonal neighbours must be free (no corner cutting)
          if (this.blocked[r * cols + nc] || this.blocked[nr * cols + c]) continue;
          step = SQRT2;
        }
        const cost = this.g[cur]! + step * (1 + this.near[ni]!) + (avoid ? avoid[ni]! * step : 0);
        if (this.seen[ni] === gen && cost >= this.g[ni]!) continue;
        this.seen[ni] = gen;
        this.g[ni] = cost;
        this.f[ni] = cost + HEURISTIC_WEIGHT * h(ni);
        this.parent[ni] = cur;
        this.push(ni);
      }
    }
    return null;
  }

  private push(i: number): void {
    const heap = this.heap;
    const f = this.f;
    let k = this.heapSize++;
    heap[k] = i;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (f[heap[p]!]! <= f[i]!) break;
      heap[k] = heap[p]!;
      k = p;
    }
    heap[k] = i;
  }

  private pop(): number {
    const heap = this.heap;
    const f = this.f;
    const top = heap[0]!;
    const last = heap[--this.heapSize]!;
    let k = 0;
    const n = this.heapSize;
    while (true) {
      let c = 2 * k + 1;
      if (c >= n) break;
      if (c + 1 < n && f[heap[c + 1]!]! < f[heap[c]!]!) c++;
      if (f[heap[c]!]! >= f[last]!) break;
      heap[k] = heap[c]!;
      k = c;
    }
    if (n > 0) heap[k] = last;
    return top;
  }
}

const grids = new WeakMap<World, NavGrid>();

/** The World's NavGrid (built on first use, structures re-synced when they change). */
export function navGrid(world: World): NavGrid {
  let g = grids.get(world);
  if (!g) {
    g = new NavGrid(world);
    grids.set(world, g);
  }
  g.sync();
  return g;
}

interface Mover {
  x: number;
  y: number;
  radius: number;
  team: Team | 'neutral';
}

/** Per-bot path follower (see file header). */
export class NavFollower {
  private path: Vec2[] = [];
  private idx = 0;
  private planGoal: Vec2 | null = null;
  private plannedAt = -1e9;
  private losGoal: Vec2 | null = null;
  private losAt = -1e9;
  private losOk = false;
  private skipCheckAt = -1e9;
  /** Number of path searches (stats). */
  plans = 0;

  /** Forget the current path and line-of-sight cache (stuck, teleport, …). */
  invalidate(): void {
    this.path = [];
    this.planGoal = null;
    this.losGoal = null;
    this.plannedAt = -1e9;
  }

  /** Point to walk toward now to reach `goal`. */
  next(world: World, u: Mover, goal: Vec2): Vec2 {
    const now = world.timeMs;
    const grid = navGrid(world);
    const r = u.radius + 2;
    if (!this.losGoal || now - this.losAt >= NAV_LOS_RECHECK_MS || Math.hypot(goal.x - this.losGoal.x, goal.y - this.losGoal.y) > 24) {
      this.losGoal = { x: goal.x, y: goal.y };
      this.losAt = now;
      this.losOk = grid.lineClear(u, goal, r);
    }
    if (this.losOk) {
      this.path = [];
      this.planGoal = null;
      return goal;
    }
    const stale =
      !this.planGoal ||
      now - this.plannedAt >= NAV_REPLAN_MS ||
      Math.hypot(goal.x - this.planGoal.x, goal.y - this.planGoal.y) > NAV_GOAL_MOVED;
    if (stale && grid.takeSearch()) {
      this.plans++;
      this.plannedAt = now;
      this.planGoal = { x: goal.x, y: goal.y };
      this.path = grid.findPath(u, goal, u.radius, u.team === 'neutral' ? undefined : u.team) ?? [];
      this.idx = 0;
      this.skipCheckAt = -1e9;
      if (this.path.length === 0) return goal;
    }
    // advance along the path
    while (this.idx < this.path.length - 1) {
      const p = this.path[this.idx]!;
      if (Math.hypot(p.x - u.x, p.y - u.y) <= NAV_POINT_REACH) {
        this.idx++;
        continue;
      }
      if (now - this.skipCheckAt >= NAV_LOS_RECHECK_MS) {
        this.skipCheckAt = now;
        if (grid.lineClear(u, this.path[this.idx + 1]!, r)) {
          this.idx++;
          continue;
        }
      }
      break;
    }
    return this.path[this.idx] ?? goal;
  }

  /** Current planned path (tests / debug). */
  get points(): readonly Vec2[] {
    return this.path;
  }
}
