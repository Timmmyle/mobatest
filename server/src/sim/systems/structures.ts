/*
 * Towers and nexus (GAME_DESIGN §4–§5, T4.1/T5.1 part).
 *
 * Spawned from MapDef.towers (+ one nexus per team at BaseDef.nexus) when the World is created.
 * Living structures are circular movement obstacles (World.obstacles); destroyed ones stop blocking.
 *
 * Protection order (data driven by tier / lane, never by id):
 *  - outer: always vulnerable;
 *  - inner: invulnerable while the outer tower of the same team + lane stands;
 *  - nexus-tier tower (base guard): invulnerable while every inner tower of its team stands
 *    (TBD: "at least one inner tower destroyed" – GAME_DESIGN does not say);
 *  - nexus (core): invulnerable while a nexus-tier tower of its team stands.
 * `invulnerable` is recomputed every tick (step 4) and synced to clients.
 *
 * Tower and nexus AI (1 shot / attackSpeed): homing shot at an enemy within range (edge distance).
 *  1. An enemy hero that damaged an allied hero (both within range) during the last damage step
 *     → switch to that hero (aggro).
 *  2. Otherwise keep the current target while it stays valid and in range.
 *  3. Otherwise the nearest non-hero enemy (minion / summon / herald), then the nearest hero.
 * Consecutive shots at the same hero deal +TOWER_RAMP_PER_HIT each (towerDamage); the count resets
 * when the tower changes target. Neutral monsters are ignored. Only units the tower's team sees
 * (World vision: fog, bush, stealth) are acquired or kept; a target that hides is dropped (a shot
 * already in flight still lands).
 * Destroyed tower: TOWER_GOLD_TEAM to every hero of the other team + `announce towerDestroyed`.
 * Destroyed nexus: World.endMatch(other team).
 */
import {
  NEXUS_STATS,
  TOWER_GOLD_TEAM,
  TOWER_STATS,
  towerDamage,
  type Stats,
  type Team,
} from '@rift/shared';
import {
  NEXUS_RADIUS,
  STRUCTURE_ARMOR,
  STRUCTURE_MR,
  TOWER_PROJECTILE_RADIUS,
  TOWER_PROJECTILE_SPEED,
  TOWER_RADIUS,
  TOWER_MINION_DAMAGE_MULT,
} from '../tuning';
import type { SimNpc, SimUnit, StructureInfo } from '../types';
import { isHero, isTargetableBy, newUnitFields } from '../units';
import type { World } from '../World';
import { edgeDistance } from './combat';
import { grantTeamGold } from './progression';

const STRUCTURE_KINDS = new Set(['tower', 'nexus']);

function structureStats(maxHp: number, damage: number, range: number, attackSpeed: number): Stats {
  return {
    maxHp,
    ad: damage,
    ap: 0,
    armor: STRUCTURE_ARMOR,
    mr: STRUCTURE_MR,
    attackSpeed,
    attackRange: range,
    moveSpeed: 0,
    cdr: 0,
    lifesteal: 0,
  };
}

function makeStructure(
  world: World,
  id: string,
  kind: 'tower' | 'nexus',
  team: Team,
  x: number,
  y: number,
  radius: number,
  stats: Stats,
  info: StructureInfo,
): SimNpc {
  const n: SimNpc = {
    ...newUnitFields(),
    id,
    kind,
    team,
    defId: info.tier,
    x,
    y,
    facing: Math.PI / 2,
    radius,
    level: 1,
    stats,
    baseStats: stats,
    hp: stats.maxHp,
    dead: false,
    attack:
      info.damage > 0
        ? { ranged: true, projectileSpeed: TOWER_PROJECTILE_SPEED, windupMs: 0, fx: 'tower' }
        : null,
    targetId: '',
    attackReadyAt: 0,
    windupEndsAt: 0,
    attackingAt: 0,
    structure: info,
  };
  world.npcs.set(id, n);
  return n;
}

/** Creates every tower of the map and both nexus. */
export function spawnStructures(world: World): void {
  for (const t of world.map.towers) {
    const s = TOWER_STATS[t.tier];
    makeStructure(world, t.id, 'tower', t.team, t.pos.x, t.pos.y, TOWER_RADIUS, structureStats(s.maxHp, s.damage, s.range, s.attackSpeed), {
      tier: t.tier,
      lane: t.lane,
      damage: s.damage,
      range: s.range,
      rampTargetId: '',
      rampHits: 0,
      aggroHeroId: '',
    });
  }
  for (const team of ['blue', 'red'] as const) {
    const p = world.map.bases[team].nexus;
    makeStructure(world, `${team}-nexus`, 'nexus', team, p.x, p.y, NEXUS_RADIUS, structureStats(NEXUS_STATS.maxHp, NEXUS_STATS.damage, NEXUS_STATS.range, NEXUS_STATS.attackSpeed), {
      tier: 'core',
      lane: 'base',
      damage: NEXUS_STATS.damage,
      range: NEXUS_STATS.range,
      rampTargetId: '',
      rampHits: 0,
      aggroHeroId: '',
    });
  }
  world.rebuildObstacles();
}

export function isStructure(u: SimUnit | undefined): u is SimNpc {
  return !!u && STRUCTURE_KINDS.has(u.kind) && !!(u as SimNpc).structure;
}

function standing(world: World, team: string, pred: (s: StructureInfo) => boolean): { alive: number; total: number } {
  let alive = 0;
  let total = 0;
  for (const n of world.npcs.values()) {
    if (!n.structure || n.team !== team || !pred(n.structure)) continue;
    total++;
    if (!n.dead) alive++;
  }
  return { alive, total };
}

/** Protection order (see file header). */
export function isProtected(world: World, s: SimNpc): boolean {
  const info = s.structure;
  if (!info) return false;
  switch (info.tier) {
    case 'outer':
      return false;
    case 'inner':
      return standing(world, s.team, (o) => o.tier === 'outer' && o.lane === info.lane).alive > 0;
    case 'nexus': {
      const inner = standing(world, s.team, (o) => o.tier === 'inner');
      return inner.total > 0 && inner.alive === inner.total;
    }
    case 'core':
      return standing(world, s.team, (o) => o.tier === 'nexus').alive > 0;
  }
}

function inTowerRange(tower: SimNpc, u: SimUnit, range: number): boolean {
  return edgeDistance(tower, u) <= range;
}

function validTarget(world: World, tower: SimNpc, u: SimUnit | undefined, range: number): u is SimUnit {
  if (!u || u.team === tower.team || u.team === 'neutral' || STRUCTURE_KINDS.has(u.kind)) return false;
  if (!isTargetableBy(tower.team, u) || !world.vision.canSeeUnit(tower.team as Team, u)) return false;
  return inTowerRange(tower, u, range);
}

function pickTarget(world: World, tower: SimNpc, range: number): SimUnit | undefined {
  let best: SimUnit | undefined;
  let bestD = Infinity;
  let bestHero: SimUnit | undefined;
  let bestHeroD = Infinity;
  for (const u of world.allUnits()) {
    if (!validTarget(world, tower, u, range)) continue;
    const d = Math.hypot(u.x - tower.x, u.y - tower.y);
    if (isHero(u)) {
      if (d < bestHeroD) {
        bestHeroD = d;
        bestHero = u;
      }
    } else if (d < bestD) {
      bestD = d;
      best = u;
    }
  }
  return best ?? bestHero;
}

function towerAi(world: World, tower: SimNpc, info: StructureInfo): void {
  const now = world.timeMs;
  const range = info.range;
  // 1. aggro: enemy hero hurting an allied hero, both in range
  let aggro: SimUnit | undefined;
  for (const hit of world.heroHits) {
    const attacker = world.heroes.get(hit.attackerId);
    const victim = world.heroes.get(hit.victimId);
    if (!attacker || !victim || victim.team !== tower.team || attacker.team === tower.team) continue;
    if (victim.dead || !inTowerRange(tower, victim, range)) continue;
    if (!validTarget(world, tower, attacker, range)) continue;
    aggro = attacker;
    break;
  }
  let target: SimUnit | undefined = aggro;
  if (!target) {
    const cur = tower.targetId ? world.getUnit(tower.targetId) : undefined;
    target = validTarget(world, tower, cur, range) ? cur : pickTarget(world, tower, range);
  }
  if (!target) {
    tower.targetId = '';
    info.rampTargetId = '';
    info.rampHits = 0;
    return;
  }
  if (target.id !== tower.targetId) {
    tower.targetId = target.id;
    info.rampTargetId = '';
    info.rampHits = 0;
  }
  info.aggroHeroId = aggro?.id ?? '';
  tower.facing = Math.atan2(target.y - tower.y, target.x - tower.x);
  if (now < tower.attackReadyAt || !tower.attack) return;
  tower.attackReadyAt = now + 1000 / Math.max(0.05, tower.stats.attackSpeed);
  tower.attackingAt = now;
  let damage = tower.stats.ad;
  if (isHero(target)) {
    const hits = info.rampTargetId === target.id ? info.rampHits : 0;
    damage = towerDamage(damage, hits);
    info.rampTargetId = target.id;
    info.rampHits = hits + 1;
  } else {
    info.rampTargetId = '';
    info.rampHits = 0;
    if (target.kind === 'minion') damage *= TOWER_MINION_DAMAGE_MULT;
  }
  world.addProjectile({
    ownerId: tower.id,
    team: tower.team,
    targetId: target.id,
    x: tower.x,
    y: tower.y,
    angle: tower.facing,
    radius: TOWER_PROJECTILE_RADIUS,
    speed: tower.attack.projectileSpeed,
    damage,
    damageType: 'physical',
    fx: tower.attack.fx,
    kind: 'tower',
  });
}

/** Step 4 (ai): protection flags + tower shots. Consumes World.heroHits of the previous damage step. */
export function structureSystem(world: World): void {
  for (const n of world.npcs.values()) {
    const info = n.structure;
    if (!info || n.dead) continue;
    n.invulnerable = isProtected(world, n);
    if (info.damage > 0) towerAi(world, n, info);
  }
  world.heroHits = [];
}

/** Step 11: a structure was destroyed (called by killUnit). */
export function onStructureDestroyed(world: World, s: SimNpc, killerId: string | undefined): void {
  const other: Team = s.team === 'blue' ? 'red' : 'blue';
  s.targetId = '';
  s.invulnerable = false;
  world.rebuildObstacles();
  if (s.structure?.tier === 'core') {
    world.endMatch(other);
    return;
  }
  grantTeamGold(world, other, TOWER_GOLD_TEAM, 'tower');
  world.emit({
    type: 'announce',
    data: { kind: 'towerDestroyed', team: s.team as Team, targetId: s.id, ...(killerId ? { actorId: killerId } : {}) },
  });
}
