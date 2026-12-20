/*
 * Lane minions (GAME_DESIGN §4–§5, T5.1).
 *
 * Spawner (step 13): first wave at MINION_FIRST_WAVE_MS, then every MINION_WAVE_INTERVAL_MS.
 * Each wave, per lane (MapDef.lanes) and per team: MINION_WAVE.melee melee then MINION_WAVE.ranged
 * ranged, lined up from BaseDef.minionSpawn[lane] along the first path segment (melee in front).
 * Kind 'minion', defId 'melee' | 'ranged', stats MINION_STATS, id 'n<k>'.
 *
 * AI (step 4, before the towers so it still sees World.heroHits of the last damage step):
 *  1. Call for help: an enemy hero that damaged an allied hero within MINION_HELP_RADIUS, itself
 *     within MINION_AGGRO_RANGE → attack that hero for MINION_HELP_MS (renewed while it keeps hitting).
 *  2. Keep the current minion / summon target while valid and within MINION_LEASH_RANGE; hero and
 *     structure targets are re-evaluated every tick (so minions go back to minions).
 *  3. Otherwise nearest enemy within MINION_AGGRO_RANGE: minion / summon / herald first, then hero,
 *     then a structure that can be damaged (protection order: `invulnerable` ones are skipped).
 *     Neutral monsters are never attacked.
 *  4. Target in range (edge to edge) → basic attack: windup MINION_WINDUP_MS then melee damage or a
 *     homing shot (fx MINION_PROJECTILE_FX); damage / event source 'minion'. Out of range → walk to it.
 *  5. No target → walk the lane waypoints (MapDef.lanes[].waypoints[team]).
 *  Rules 1–3 only consider units the minion's team sees (World vision: fog, bush, stealth, vision.ts);
 *  a target that hides (e.g. walks into a bush unseen) is dropped and the minion goes back to the lane.
 *  Taunt ignores vision. Shots already in flight still land.
 *  Walking slides along walls and structures and side-steps when stuck (walk.ts). Minions push each
 *  other apart softly and are pushed (one way) out of heroes.
 * Death (step 11): MINION_GOLD to the hero that landed the last hit (summon → owner, +1 CS),
 * MINION_XP split among enemy heroes within XP_SHARE_RADIUS (shareXpNear).
 *
 * Rift Herald (boss reward, spawnHerald): kind 'herald', stats CampReward.heraldStats, spawned at the
 * team's minion spawn of the lane with the fewest living enemy lane towers (ties: match RNG), walks
 * that lane with the minion AI but ranks structures first (sticky on them), ignores calls for help,
 * deals HERALD_STRUCTURE_DAMAGE_MULT × damage to structures and despawns after its duration.
 * Towers and minions treat it like a minion. No gold / XP / CS when it dies (TBD).
 */
import {
  MINION_GOLD,
  MINION_STATS,
  MINION_WAVE,
  MINION_WAVE_INTERVAL_MS,
  MINION_XP,
  findFreeSpot,
  resolveCircle,
  type LaneDef,
  type Stats,
  type Team,
  type Vec2,
} from '@rift/shared';
import { dealDamage } from '../skills/effects';
import {
  BASIC_PROJECTILE_RADIUS,
  MINION_AGGRO_RANGE,
  MINION_HELP_MS,
  MINION_HELP_RADIUS,
  MINION_LEASH_RANGE,
  MINION_PROJECTILE_FX,
  MINION_PROJECTILE_SPEED,
  MINION_RADIUS,
  MINION_SEPARATION_MAX_PUSH,
  MINION_SEPARATION_RATE,
  MINION_SPAWN_SPACING,
  MINION_WINDUP_MS,
  WAYPOINT_PASS,
  WAYPOINT_REACH,
  HERALD_RADIUS,
  HERALD_STRUCTURE_DAMAGE_MULT,
  HERALD_WINDUP_MS,
  MINION_STRUCTURE_DAMAGE_MULT,
} from '../tuning';
import type { MinionInfo, SimHero, SimNpc, SimSummon, SimUnit } from '../types';
import { canAttack, canChase, canMove, isHero, isTargetableBy, newUnitFields, tauntSourceOf } from '../units';
import type { World } from '../World';
import { edgeDistance } from './combat';
import { grantGold, shareXpNear } from './progression';
import { walkToward } from './walk';

export type MinionType = 'melee' | 'ranged';

function otherTeam(t: Team): Team {
  return t === 'blue' ? 'red' : 'blue';
}

/** Creates one minion of `team` on `lane` at `at`. */
export function spawnMinion(world: World, team: Team, lane: LaneDef, type: MinionType, at: Vec2): SimNpc {
  const stats = { ...MINION_STATS[type] };
  const radius = MINION_RADIUS[type];
  const p = findFreeSpot(world.grid, at.x, at.y, radius);
  const path = lane.waypoints[team];
  const first = path[1] ?? path[0] ?? p;
  const info: MinionInfo = {
    type,
    lane: lane.id,
    path,
    wp: path.length > 1 ? 1 : path.length,
    xp: MINION_XP[type],
    gold: MINION_GOLD[type],
    stuckCheckAt: -1,
    stuckX: 0,
    stuckY: 0,
    sidestepUntil: 0,
    sidestepSign: 1,
    helpUntil: 0,
  };
  const n: SimNpc = {
    ...newUnitFields(),
    id: world.nextEntityIdFor('n'),
    kind: 'minion',
    team,
    defId: type,
    x: p.x,
    y: p.y,
    facing: Math.atan2(first.y - p.y, first.x - p.x),
    radius,
    level: 1,
    stats,
    baseStats: stats,
    hp: stats.maxHp,
    dead: false,
    attack: {
      ranged: type === 'ranged',
      projectileSpeed: MINION_PROJECTILE_SPEED,
      windupMs: MINION_WINDUP_MS[type],
      fx: type === 'ranged' ? MINION_PROJECTILE_FX : 'minion_melee',
    },
    targetId: '',
    attackReadyAt: 0,
    windupEndsAt: 0,
    attackingAt: 0,
    minion: info,
  };
  world.npcs.set(n.id, n);
  return n;
}

/** Lane for a new herald of `team`: fewest living enemy lane towers, ties broken by the match RNG. */
export function heraldLane(world: World, team: Team): LaneDef | undefined {
  const lanes = world.map.lanes;
  if (lanes.length === 0) return undefined;
  const count = (lane: LaneDef) => {
    let n = 0;
    for (const u of world.npcs.values()) if (u.structure && !u.dead && u.team !== team && u.structure.lane === lane.id) n++;
    return n;
  };
  const counts = lanes.map(count);
  const min = Math.min(...counts);
  const best = lanes.filter((_, i) => counts[i] === min);
  return best.length === 1 ? best[0] : best[world.rng.int(0, best.length - 1)];
}

/** Rift Herald for `team` (boss reward). Returns undefined when the map has no lanes. */
export function spawnHerald(world: World, team: Team, heraldStats: Stats, durationMs: number, lane = heraldLane(world, team)): SimNpc | undefined {
  if (!lane) return undefined;
  const path = lane.waypoints[team];
  const at = world.map.bases[team].minionSpawn[lane.id] ?? path[0];
  if (!at) return undefined;
  const p = findFreeSpot(world.grid, at.x, at.y, HERALD_RADIUS);
  const first = path[1] ?? path[0] ?? p;
  const stats = { ...heraldStats };
  const n: SimNpc = {
    ...newUnitFields(),
    id: world.nextEntityIdFor('n'),
    kind: 'herald',
    team,
    defId: 'herald',
    x: p.x,
    y: p.y,
    facing: Math.atan2(first.y - p.y, first.x - p.x),
    radius: HERALD_RADIUS,
    level: 1,
    stats,
    baseStats: stats,
    hp: stats.maxHp,
    dead: false,
    attack: { ranged: false, projectileSpeed: MINION_PROJECTILE_SPEED, windupMs: HERALD_WINDUP_MS, fx: 'herald' },
    targetId: '',
    attackReadyAt: 0,
    windupEndsAt: 0,
    attackingAt: 0,
    minion: {
      type: 'melee',
      lane: lane.id,
      path,
      wp: path.length > 1 ? 1 : path.length,
      xp: 0,
      gold: 0,
      stuckCheckAt: -1,
      stuckX: 0,
      stuckY: 0,
      sidestepUntil: 0,
      sidestepSign: 1,
      helpUntil: 0,
    },
    herald: { expiresAt: world.timeMs + durationMs },
  };
  world.npcs.set(n.id, n);
  world.emit({ type: 'announce', data: { kind: 'heraldSpawned', team, targetId: n.id } });
  return n;
}

/** Spawns one wave on every lane for every enabled team. */
export function spawnWave(world: World): void {
  const order: MinionType[] = [];
  for (let i = 0; i < MINION_WAVE.melee; i++) order.push('melee');
  for (let i = 0; i < MINION_WAVE.ranged; i++) order.push('ranged');
  for (const lane of world.map.lanes) {
    for (const team of world.minionTeams) {
      const spawn = world.map.bases[team].minionSpawn[lane.id] ?? lane.waypoints[team][0];
      if (!spawn) continue;
      const next = lane.waypoints[team][1] ?? spawn;
      const len = Math.hypot(next.x - spawn.x, next.y - spawn.y) || 1;
      const dx = (next.x - spawn.x) / len;
      const dy = (next.y - spawn.y) / len;
      // melee in front (farthest along the lane), ranged at the back; small zig-zag sideways
      order.forEach((type, i) => {
        const ahead = (order.length - 1 - i) * MINION_SPAWN_SPACING;
        const side = (i % 2 === 0 ? 1 : -1) * 10;
        spawnMinion(world, team, lane, type, { x: spawn.x + dx * ahead - dy * side, y: spawn.y + dy * ahead + dx * side });
      });
    }
  }
  world.waveCount++;
}

/** Step 13: minion waves. */
export function minionSpawnSystem(world: World): void {
  if (!world.minionsEnabled) return;
  if (world.timeMs < world.nextWaveAt) return;
  spawnWave(world);
  world.nextWaveAt += MINION_WAVE_INTERVAL_MS;
}

function isStructureKind(u: SimUnit): boolean {
  return u.kind === 'tower' || u.kind === 'nexus';
}

/** Can minion `m` attack `u` at all (ignoring distance and vision)? */
function attackableAny(m: SimNpc, u: SimUnit | undefined): u is SimUnit {
  if (!u || u.team === m.team || u.team === 'neutral' || u.invulnerable) return false;
  return isTargetableBy(m.team, u);
}

/** Can minion `m` attack `u` (ignoring distance)? Only units its team sees (fog / bush, vision.ts). */
function attackable(world: World, m: SimNpc, u: SimUnit | undefined): u is SimUnit {
  return attackableAny(m, u) && world.vision.canSeeUnit(m.team as Team, u);
}

/** Distance from the minion center to the unit's edge. */
function reach(m: SimNpc, u: SimUnit): number {
  return Math.hypot(u.x - m.x, u.y - m.y) - u.radius;
}

function pickTarget(world: World, m: SimNpc, foes: readonly SimUnit[]): SimUnit | undefined {
  let best: SimUnit | undefined;
  let bestD = Infinity;
  let bestRank = 3;
  for (const u of foes) {
    if (!attackable(world, m, u)) continue;
    const d = reach(m, u);
    if (d > MINION_AGGRO_RANGE) continue;
    // minion: minions/summons/herald → heroes → structures; herald: structures → minions → heroes
    const rank = m.herald ? (isStructureKind(u) ? 0 : isHero(u) ? 2 : 1) : isHero(u) ? 1 : isStructureKind(u) ? 2 : 0;
    if (rank < bestRank || (rank === bestRank && d < bestD)) {
      best = u;
      bestD = d;
      bestRank = rank;
    }
  }
  return best;
}

/** Enemy hero that just hurt an allied hero near `m` (call for help). */
function helpTarget(world: World, m: SimNpc): SimUnit | undefined {
  for (const hit of world.heroHits) {
    const victim = world.heroes.get(hit.victimId);
    const attacker = world.heroes.get(hit.attackerId);
    if (!victim || !attacker || victim.team !== m.team || victim.dead) continue;
    if (Math.hypot(victim.x - m.x, victim.y - m.y) > MINION_HELP_RADIUS) continue;
    if (!attackable(world, m, attacker) || reach(m, attacker) > MINION_AGGRO_RANGE) continue;
    return attacker;
  }
  return undefined;
}

function chooseTarget(world: World, m: SimNpc, info: MinionInfo, foes: readonly SimUnit[]): SimUnit | undefined {
  const now = world.timeMs;
  // taunt overrides every rule (Thiết Ngưu 1)
  const taunter = tauntSourceOf(world, m);
  if (taunter && attackableAny(m, taunter)) return taunter;
  const cur = m.targetId ? world.getUnit(m.targetId) : undefined;
  const curValid = attackable(world, m, cur) && reach(m, cur) <= MINION_LEASH_RANGE;
  if (m.herald) {
    // sticky on structures and units; re-picks only when the target is gone / out of reach
    if (curValid && (isStructureKind(cur) || !isHero(cur))) return cur;
    return pickTarget(world, m, foes);
  }
  const helping = curValid && isHero(cur) && now < info.helpUntil;
  if (world.heroHits.length && !helping) {
    const help = helpTarget(world, m);
    if (help) {
      info.helpUntil = now + MINION_HELP_MS;
      return help;
    }
  }
  if (helping) return cur;
  // sticky on minions / summons; heroes and structures are re-evaluated (minions come first)
  if (curValid && !isHero(cur) && !isStructureKind(cur)) return cur;
  return pickTarget(world, m, foes);
}

function minionAttack(world: World, m: SimNpc, target: SimUnit): void {
  const now = world.timeMs;
  const attack = m.attack!;
  m.facing = Math.atan2(target.y - m.y, target.x - m.x);
  if (!canAttack(m)) {
    m.windupEndsAt = 0;
    return;
  }
  if (m.windupEndsAt === 0) {
    if (now < m.attackReadyAt) return;
    m.attackReadyAt = now + 1000 / Math.max(0.05, m.stats.attackSpeed);
    m.windupEndsAt = Math.max(now + (attack.windupMs ?? 0), 1e-9);
    m.attackingAt = now;
  }
  if (now < m.windupEndsAt) return;
  m.windupEndsAt = 0;
  if (attack.ranged) {
    world.addProjectile({
      ownerId: m.id,
      team: m.team,
      targetId: target.id,
      x: m.x + Math.cos(m.facing) * m.radius,
      y: m.y + Math.sin(m.facing) * m.radius,
      angle: m.facing,
      radius: BASIC_PROJECTILE_RADIUS,
      speed: attack.projectileSpeed,
      damage: isStructureKind(target) ? m.stats.ad * MINION_STRUCTURE_DAMAGE_MULT : m.stats.ad,
      damageType: 'physical',
      fx: attack.fx,
      kind: 'minion',
    });
  } else {
    const structureMult = m.herald ? HERALD_STRUCTURE_DAMAGE_MULT : MINION_STRUCTURE_DAMAGE_MULT;
    const raw = isStructureKind(target) ? m.stats.ad * structureMult : m.stats.ad;
    dealDamage(world, m, target, raw, 'physical', { basic: false, kind: 'minion' });
  }
}

/** Walks the lane: advances the waypoint index when reached / passed, then steps toward it. */
function followLane(world: World, m: SimNpc, info: MinionInfo): void {
  const path = info.path;
  while (info.wp < path.length) {
    const wp = path[info.wp]!;
    const d = Math.hypot(wp.x - m.x, wp.y - m.y);
    const next = path[info.wp + 1];
    const passed = next !== undefined && d < WAYPOINT_PASS && Math.hypot(next.x - m.x, next.y - m.y) < Math.hypot(next.x - wp.x, next.y - wp.y);
    if (d <= WAYPOINT_REACH || passed) info.wp++;
    else break;
  }
  const goal = path[Math.min(info.wp, path.length - 1)];
  if (!goal) return;
  // the last waypoint is the enemy nexus (an obstacle): stop next to it
  const stopAt = info.wp >= path.length ? WAYPOINT_REACH : 0;
  walkToward(world, m, goal.x, goal.y, stopAt, m.stats.moveSpeed, info);
}

/** Step 4: minion AI (see file header). */
export function minionAiSystem(world: World): void {
  let any = false;
  for (const n of world.npcs.values()) {
    if (n.minion) {
      any = true;
      break;
    }
  }
  if (!any) return;
  // enemy candidates per team, built once per tick
  const foes: Record<Team, SimUnit[]> = { blue: [], red: [] };
  for (const u of world.allUnits()) {
    if (u.dead || u.team === 'neutral') continue;
    foes[otherTeam(u.team)].push(u);
  }
  for (const m of world.npcs.values()) {
    const info = m.minion;
    if (!info || m.dead) continue;
    if (m.herald && world.timeMs >= m.herald.expiresAt) {
      world.npcs.delete(m.id); // time is up: the herald vanishes (no death, no reward)
      continue;
    }
    if (m.motion) {
      m.windupEndsAt = 0;
      continue;
    }
    const target = chooseTarget(world, m, info, foes[m.team as Team]);
    if (!target) {
      m.targetId = '';
      m.windupEndsAt = 0;
      if (canMove(m)) followLane(world, m, info);
      continue;
    }
    if (target.id !== m.targetId) m.windupEndsAt = 0;
    m.targetId = target.id;
    if (edgeDistance(m, target) > m.stats.attackRange) {
      m.windupEndsAt = 0;
      if (canChase(m)) walkToward(world, m, target.x, target.y, m.radius + target.radius + m.stats.attackRange - 1, m.stats.moveSpeed, info);
    } else minionAttack(world, m, target);
  }
  separateMinions(world);
}

/** Soft push between minions; heroes push minions (one way: hero prediction is never disturbed). */
function separateMinions(world: World): void {
  const list: SimNpc[] = [];
  for (const n of world.npcs.values()) if (n.minion && !n.dead && !n.motion) list.push(n);
  if (list.length === 0) return;
  const px = new Float64Array(list.length);
  const py = new Float64Array(list.length);
  let any = false;
  const pushPair = (i: number, bx: number, by: number, br: number, j: number) => {
    const a = list[i]!;
    const min = a.radius + br;
    let dx = bx - a.x;
    let dy = by - a.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= min * min) return;
    const d = Math.sqrt(d2);
    if (d > 1e-6) {
      dx /= d;
      dy /= d;
    } else {
      dx = 1;
      dy = 0;
    }
    const push = Math.min((min - d) * MINION_SEPARATION_RATE * (j >= 0 ? 0.5 : 1), MINION_SEPARATION_MAX_PUSH);
    px[i] -= dx * push;
    py[i] -= dy * push;
    if (j >= 0) {
      px[j] += dx * push;
      py[j] += dy * push;
    }
    any = true;
  };
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      pushPair(i, b.x, b.y, b.radius, j);
    }
    for (const h of world.heroes.values()) if (!h.dead) pushPair(i, h.x, h.y, h.radius, -1);
  }
  if (!any) return;
  for (let i = 0; i < list.length; i++) {
    if (px[i] === 0 && py[i] === 0) continue;
    const m = list[i]!;
    const p = resolveCircle(world.grid, m.x + px[i]!, m.y + py[i]!, m.radius);
    m.x = p.x;
    m.y = p.y;
  }
}

/** Killer credit: summons credit their owner. */
function creditHero(world: World, killerId: string | undefined): SimHero | undefined {
  let u = killerId ? world.getUnit(killerId) : undefined;
  if (u && u.kind === 'summon') u = world.getUnit((u as SimSummon).ownerId);
  return isHero(u) ? u : undefined;
}

/** Step 11: a minion died (called by killUnit). */
export function onMinionDeath(world: World, m: SimNpc, killerId: string | undefined): void {
  world.npcs.delete(m.id);
  const info = m.minion;
  if (!info) return;
  if (m.herald) return; // TBD: no reward for killing a herald
  const hero = creditHero(world, killerId);
  if (hero && hero.team !== m.team) {
    hero.cs++;
    grantGold(world, hero, info.gold, 'minion');
  }
  if (m.team !== 'neutral') shareXpNear(world, otherTeam(m.team), m, info.xp);
}
