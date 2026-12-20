/*
 * Vision (fog of war, bushes). Computed twice per tick: at the start of World.step() (rotates
 * prevVisible; used by the AI and command checks of that tick) and as system 14 at the end (in place,
 * for the room: MatchRoom.syncViews + event filter).
 * AI and commands only act on what their team sees (canSeeUnit): minions, herald, towers (incl. the
 * nexus tower), summons and hero bots only acquire / keep visible targets; player `attack` and
 * unit-targeted casts ignore hidden units (fog cheat guard). Taunt ignores vision; shots already in
 * flight and ground skillshots still hit. Neutral monsters have no vision: a camp forgets an attacker
 * hidden in a bush (hiddenInBushFrom) once its last hit is older than MONSTER_BUSH_FORGET_MS.
 *
 * Rules (GAME_DESIGN §5, decisions in ARCHITECTURE §8 / §10):
 *  - Vision sources of a team: living heroes (VISION_RADIUS.hero, `nearsight` caps it to its power),
 *    summons / minions / herald (VISION_RADIUS.minion), living towers + nexus (VISION_RADIUS.tower)
 *    and the team's fountain (as a tower). Walls never block vision: radius only.
 *  - Own units: always visible. Enemy towers / nexus (alive or ruined): always visible.
 *  - Stealth: an enemy with status `stealth` is never visible (no true sight in the game).
 *  - Bush: a unit standing in bush B is visible to the other team only if one of that team's
 *    units stands in the same bush B (4-connected bush tiles), or is within BUSH_REVEAL_RANGE px,
 *    or the unit dealt damage in the last BUSH_ATTACK_REVEAL_MS (then only the radius rule applies).
 *  - Otherwise: visible when inside the vision radius of any source of the team.
 *  - Neutral monsters follow the same rules (no "camp alive" info is sent separately).
 * Cost: O(targets × sources) with early exit per target, sources sorted by radius (towers and
 * heroes first). ~100 units × ~40 sources per team: a few µs to a few tens of µs per tick.
 */
import { VISION_RADIUS, type MapDef, type Team } from '@rift/shared';
import { BUSH_ATTACK_REVEAL_MS, BUSH_REVEAL_RANGE } from '../tuning';
import type { SimUnit } from '../types';
import type { World } from '../World';

export const TEAMS: readonly Team[] = ['blue', 'red'];

/** Bush component id per tile (−1 = no bush). Bush tiles are grouped 4-connected. */
export function buildBushIds(map: MapDef): Int16Array {
  const ids = new Int16Array(map.cols * map.rows).fill(-1);
  let next = 0;
  const stack: number[] = [];
  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      const i = r * map.cols + c;
      if (ids[i] !== -1 || map.tiles[r]![c] !== '"') continue;
      const id = next++;
      ids[i] = id;
      stack.push(i);
      while (stack.length) {
        const j = stack.pop()!;
        const jc = j % map.cols;
        const jr = (j - jc) / map.cols;
        const nbrs = [
          [jc - 1, jr],
          [jc + 1, jr],
          [jc, jr - 1],
          [jc, jr + 1],
        ] as const;
        for (const [nc, nr] of nbrs) {
          if (nc < 0 || nr < 0 || nc >= map.cols || nr >= map.rows) continue;
          const k = nr * map.cols + nc;
          if (ids[k] !== -1 || map.tiles[nr]![nc] !== '"') continue;
          ids[k] = id;
          stack.push(k);
        }
      }
    }
  }
  return ids;
}

/** Vision sources of one team, struct-of-arrays (rebuilt every tick). */
class Sources {
  n = 0;
  x = new Float64Array(64);
  y = new Float64Array(64);
  r2 = new Float64Array(64);
  bush = new Int16Array(64);

  clear(): void {
    this.n = 0;
  }

  push(x: number, y: number, r: number, bush: number): void {
    if (this.n === this.x.length) {
      const grow = <T extends Float64Array | Int16Array>(a: T): T => {
        const b = new (a.constructor as new (n: number) => T)(a.length * 2);
        b.set(a);
        return b;
      };
      this.x = grow(this.x);
      this.y = grow(this.y);
      this.r2 = grow(this.r2);
      this.bush = grow(this.bush);
    }
    const i = this.n++;
    this.x[i] = x;
    this.y[i] = y;
    this.r2[i] = r * r;
    this.bush[i] = bush;
  }
}

export class VisionState {
  readonly bushIds: Int16Array;
  private readonly sources: Record<Team, Sources> = { blue: new Sources(), red: new Sources() };
  /** Enemy / neutral unit ids visible to each team after the last update (own units are not listed). */
  visible: Record<Team, Set<string>> = { blue: new Set(), red: new Set() };
  /** The sets of the update before (units removed this tick: "was it visible?"). */
  prevVisible: Record<Team, Set<string>> = { blue: new Set(), red: new Set() };
  /** Match time of the last update (−1 = never). */
  updatedAt = -1;

  constructor(private readonly map: MapDef) {
    this.bushIds = buildBushIds(map);
  }

  /** Bush id at a world point (−1 = not in a bush). */
  bushAt(x: number, y: number): number {
    const c = Math.floor(x / this.map.tileSize);
    const r = Math.floor(y / this.map.tileSize);
    if (c < 0 || r < 0 || c >= this.map.cols || r >= this.map.rows) return -1;
    return this.bushIds[r * this.map.cols + c]!;
  }

  /**
   * Recomputes sources and visible sets (start of every tick for the AI, system 14, and the room on
   * join). `rotate` = the current sets become `prevVisible` first; false (system 14, after the start
   * of tick update) recomputes in place so `prevVisible` stays the sets of the previous tick's end.
   */
  update(world: World, rotate = true): void {
    for (const team of TEAMS) this.sources[team].clear();
    const now = world.timeMs;
    for (const team of TEAMS) {
      const f = world.map.bases[team].fountain;
      this.sources[team].push(f.x, f.y, VISION_RADIUS.tower, this.bushAt(f.x, f.y));
    }
    for (const n of world.npcs.values()) {
      if (n.dead || n.team === 'neutral') continue;
      const r = n.kind === 'tower' || n.kind === 'nexus' ? VISION_RADIUS.tower : VISION_RADIUS.minion;
      this.sources[n.team].push(n.x, n.y, r, this.bushAt(n.x, n.y));
    }
    for (const h of world.heroes.values()) {
      if (h.dead) continue;
      this.sources[h.team].push(h.x, h.y, visionRadiusOf(h, VISION_RADIUS.hero, now), this.bushAt(h.x, h.y));
    }
    for (const s of world.summons.values()) {
      if (s.dead) continue;
      this.sources[s.team].push(s.x, s.y, visionRadiusOf(s, VISION_RADIUS.minion, now), this.bushAt(s.x, s.y));
    }

    for (const team of TEAMS) {
      if (rotate) {
        const prev = this.prevVisible[team];
        this.prevVisible[team] = this.visible[team];
        this.visible[team] = prev;
      }
      const out = this.visible[team];
      out.clear();
      for (const h of world.heroes.values()) if (h.team !== team && this.computeUnit(team, h, now)) out.add(h.id);
      for (const s of world.summons.values()) if (s.team !== team && this.computeUnit(team, s, now)) out.add(s.id);
      for (const n of world.npcs.values()) if (n.team !== team && this.computeUnit(team, n, now)) out.add(n.id);
    }
    this.updatedAt = now;
  }

  /** Can `team` see `u` (as of the last update)? Own units: always. */
  canSeeUnit(team: Team, u: SimUnit): boolean {
    return u.team === team || this.visible[team].has(u.id);
  }

  /**
   * Can `team` see the unit with this id? Units that no longer exist (died / removed this tick)
   * answer from the previous update, then from `fallback` (event point) if given.
   */
  canSeeId(team: Team, id: string, world: World, fallback?: { x: number; y: number }): boolean {
    const u = world.getUnit(id);
    if (u) return this.canSeeUnit(team, u);
    if (this.visible[team].has(id) || this.prevVisible[team].has(id)) return true;
    return fallback ? this.canSeePoint(team, fallback.x, fallback.y) : false;
  }

  /** Can `team` see a world point (bush rule included)? `extent` widens the radius test (zones). */
  canSeePoint(team: Team, x: number, y: number, extent = 0): boolean {
    const bush = this.bushAt(x, y);
    return this.seenBy(team, x, y, bush, extent, false);
  }

  /**
   * Monsters have no team vision: `u` is hidden from `watchers` (a camp) when it stands in a bush, was
   * not revealed by attacking (BUSH_ATTACK_REVEAL_MS) and no watcher stands in the same bush or within
   * BUSH_REVEAL_RANGE. Stealth is checked by the caller (isTargetableBy).
   */
  hiddenInBushFrom(u: SimUnit, watchers: readonly SimUnit[], now: number): boolean {
    const bush = this.bushAt(u.x, u.y);
    if (bush < 0 || (u.revealedUntil ?? 0) > now) return false;
    const near2 = BUSH_REVEAL_RANGE * BUSH_REVEAL_RANGE;
    for (const w of watchers) {
      if (w.dead) continue;
      const dx = w.x - u.x;
      const dy = w.y - u.y;
      if (dx * dx + dy * dy <= near2 || this.bushAt(w.x, w.y) === bush) return false;
    }
    return true;
  }

  /** Visibility of one enemy / neutral unit for `team`, from the current sources. */
  private computeUnit(team: Team, u: SimUnit, now: number): boolean {
    if (u.kind === 'tower' || u.kind === 'nexus') return true;
    if (hasStealth(u)) return false;
    const bush = this.bushAt(u.x, u.y);
    const revealed = (u.revealedUntil ?? 0) > now;
    return this.seenBy(team, u.x, u.y, bush, 0, revealed);
  }

  private seenBy(team: Team, x: number, y: number, bush: number, extent: number, ignoreBush: boolean): boolean {
    const s = this.sources[team];
    if (bush >= 0 && !ignoreBush) {
      const near2 = BUSH_REVEAL_RANGE * BUSH_REVEAL_RANGE;
      for (let i = 0; i < s.n; i++) {
        if (s.bush[i] === bush) return true;
        const dx = s.x[i]! - x;
        const dy = s.y[i]! - y;
        if (dx * dx + dy * dy <= near2) return true;
      }
      return false;
    }
    for (let i = 0; i < s.n; i++) {
      const dx = s.x[i]! - x;
      const dy = s.y[i]! - y;
      const d2 = dx * dx + dy * dy;
      if (extent > 0) {
        const r = Math.sqrt(s.r2[i]!) + extent;
        if (d2 <= r * r) return true;
      } else if (d2 <= s.r2[i]!) return true;
    }
    return false;
  }
}

function hasStealth(u: SimUnit): boolean {
  for (const s of u.statuses) if (s.type === 'stealth') return true;
  return false;
}

/** Vision radius of a unit: `nearsight` (Vesk ult) caps it to the status power. */
function visionRadiusOf(u: SimUnit, base: number, now: number): number {
  let r = base;
  for (const s of u.statuses) if (s.type === 'nearsight' && s.endsAt > now && s.power > 0) r = Math.min(r, s.power);
  return r;
}

/** System 14 (in place: the start of tick update already rotated prevVisible). */
export function visionSystem(world: World): void {
  world.vision.update(world, false);
}

/** Marks an attacker as revealed (bush) after it dealt damage. */
export function revealAttacker(u: SimUnit, now: number): void {
  u.revealedUntil = now + BUSH_ATTACK_REVEAL_MS;
}
