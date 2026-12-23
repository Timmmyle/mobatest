/*
 * Jungle camps (GAME_DESIGN §5, T4.1). Camp templates: JungleCampDef (shared JUNGLE_CAMPS) looked up
 * by CampPlacement.campDefId; nothing depends on camp / monster ids.
 *
 * Spawner (step 13): a camp spawns all its monsters at `firstSpawnMs`, then `respawnMs` after its
 * last monster died. Boss camp spawn → `announce bossSpawned`.
 *
 * Monster AI (step 4):
 *  - idle until hit; any hit on a monster adds the attacker to the camp aggro list (damage step),
 *    and the WHOLE camp fights back, each monster attacking the nearest unit of that list;
 *  - a monster farther than JUNGLE_LEASH_RANGE from its camp center, or a camp whose aggro list has
 *    no valid unit left (dead, stealthed, untargetable, or hidden in a bush: standing in one, not
 *    revealed by attacking within BUSH_ATTACK_REVEAL_MS, and no camp monster in the same bush or within
 *    BUSH_REVEAL_RANGE – monsters never see into bushes – and its last hit on the camp is older than
 *    MONSTER_BUSH_FORGET_MS, or beyond the leash from the camp without a hit for MONSTER_FAR_FORGET_MS),
 *    resets: every monster walks home (MONSTER_RETURN_SPEED_MULT faster), invulnerable and ignoring
 *    everyone, and is healed to full on arrival;
 *  - monsters walk around walls (grid paths, bots/pathfind.ts). One that makes no progress for
 *    MONSTER_STUCK_MS resets its camp when chasing, and is put back on its spot when going home, so
 *    a monster can never stay wedged (and invulnerable) behind a wall.
 * Rewards (on death): XP + gold of the MonsterDef to the killer (summon → owner).
 * Camp cleared: CampReward 'buff' → timed passive on the killer hero for durationMs (lost on death, TBD);
 * boss (kind 'boss') → BOSS_XP_TEAM to every hero of the killer's team + `announce bossKilled`.
 * CampReward 'herald' (boss, killed by a hero or its summon): the killer's team gets a Rift Herald
 * (minions.ts spawnHerald). Jungle last hits count as CS.
 */
import {
  BOSS_XP_TEAM,
  JUNGLE_LEASH_RANGE,
  TICK_MS,
  findFreeSpot,
  moveCircle,
  type JungleCampDef,
  type MonsterDef,
  type Vec2,
} from '@rift/shared';
import { NavFollower } from '../bots/pathfind';
import { pushOutOfObstacles } from '../obstacles';
import { dealDamage } from '../skills/effects';
import {
  BASIC_PROJECTILE_RADIUS,
  CAMP_SPREAD,
  MONSTER_BUSH_FORGET_MS,
  MONSTER_FAR_FORGET_MS,
  MONSTER_PROJECTILE_SPEED,
  MONSTER_RETURN_SPEED_MULT,
  MONSTER_STUCK_MIN_MOVE,
  MONSTER_STUCK_MS,
} from '../tuning';
import type { SimCamp, SimHero, SimNpc, SimSummon, SimUnit } from '../types';
import { canAttack, canChase, canMove, isHero, isTargetableBy, newUnitFields, tauntSourceOf } from '../units';
import type { World } from '../World';
import { edgeDistance } from './combat';
import { grantGold, grantTeamXp, grantXp } from './progression';
import { spawnHerald } from './minions';
import { applyTimedPassive, clearUnitEffects } from './status';

/** Monster spawn spots: CampPlacement.spawns, else the first at the center and the rest on a ring. */
function campSpawns(world: World, pos: Vec2, def: JungleCampDef, given: readonly Vec2[] | undefined): Vec2[] {
  const out: Vec2[] = [];
  const n = def.monsters.length;
  for (let i = 0; i < n; i++) {
    const m = def.monsters[i]!;
    let p = given?.[i];
    if (!p) {
      if (i === 0) p = pos;
      else {
        const ang = ((i - 1) / Math.max(1, n - 1)) * Math.PI * 2 + Math.PI / 2;
        p = { x: pos.x + Math.cos(ang) * CAMP_SPREAD, y: pos.y + Math.sin(ang) * CAMP_SPREAD };
      }
    }
    out.push(findFreeSpot(world.grid, p.x, p.y, m.collisionRadius));
  }
  return out;
}

/** Builds the camp list from MapDef.camps (unknown campDefId → warning, skipped). */
export function setupCamps(world: World, defs: Readonly<Record<string, JungleCampDef>>): void {
  for (const c of world.map.camps) {
    const def = defs[c.campDefId];
    if (!def) {
      if (Object.keys(defs).length > 0) world.warnOnce(`camp '${c.id}': unknown campDefId '${c.campDefId}'`);
      continue;
    }
    world.camps.push({
      id: c.id,
      def,
      x: c.pos.x,
      y: c.pos.y,
      spawns: campSpawns(world, c.pos, def, c.spawns),
      alive: [],
      spawnAt: def.firstSpawnMs,
      aggro: new Map(),
    });
  }
}

function spawnMonster(world: World, camp: SimCamp, m: MonsterDef, at: Vec2): SimNpc {
  const facing = Math.atan2(camp.y - at.y, camp.x - at.x) || Math.PI / 2;
  const n: SimNpc = {
    ...newUnitFields(),
    id: world.nextEntityIdFor('m'),
    kind: camp.def.kind === 'boss' ? 'boss' : 'monster',
    team: 'neutral',
    defId: m.id,
    x: at.x,
    y: at.y,
    facing,
    radius: m.collisionRadius,
    level: 1,
    stats: { ...m.stats },
    baseStats: { ...m.stats },
    hp: m.stats.maxHp,
    dead: false,
    attack: {
      ranged: m.basicAttack.type === 'ranged',
      projectileSpeed: m.basicAttack.projectileSpeed ?? MONSTER_PROJECTILE_SPEED,
      windupMs: m.basicAttack.windupMs ?? 0,
      fx: `monster_${m.id}`,
    },
    targetId: '',
    attackReadyAt: 0,
    windupEndsAt: 0,
    attackingAt: 0,
    monster: { campId: camp.id, homeX: at.x, homeY: at.y, homeFacing: facing, xp: m.xp, gold: m.gold, returning: false, progressAt: 0, progressX: at.x, progressY: at.y },
  };
  world.npcs.set(n.id, n);
  return n;
}

/** Step 13: camp (re)spawns. */
export function jungleSpawnSystem(world: World): void {
  const now = world.timeMs;
  for (const camp of world.camps) {
    if (camp.alive.length > 0 || now < camp.spawnAt) continue;
    camp.aggro.clear();
    camp.def.monsters.forEach((m, i) => camp.alive.push(spawnMonster(world, camp, m, camp.spawns[i] ?? camp).id));
    camp.spawnAt = Infinity;
    if (camp.def.kind === 'boss') world.emit({ type: 'announce', data: { kind: 'bossSpawned', targetId: camp.alive[0] } });
  }
}

function campOf(world: World, m: SimNpc): SimCamp | undefined {
  const id = m.monster?.campId;
  return id ? world.camps.find((c) => c.id === id) : undefined;
}

/** Damage step: a monster took damage from `sourceId` → its camp fights back. */
export function onMonsterDamaged(world: World, m: SimNpc, sourceId: string): void {
  if (!m.monster || m.monster.returning || !sourceId) return;
  const camp = campOf(world, m);
  if (camp) camp.aggro.set(sourceId, world.timeMs);
}

/** Living, not returning monsters of a camp. */
function campWatchers(world: World, camp: SimCamp): SimNpc[] {
  const out: SimNpc[] = [];
  for (const id of camp.alive) {
    const m = world.npcs.get(id);
    if (m && !m.dead && !m.monster?.returning) out.push(m);
  }
  return out;
}

function validAggro(u: SimUnit | undefined): u is SimUnit {
  return !!u && u.team !== 'neutral' && isTargetableBy('neutral', u);
}

/** Every monster of the camp walks home (invulnerable) and forgets its attackers. */
export function resetCamp(world: World, camp: SimCamp): void {
  camp.aggro.clear();
  for (const id of camp.alive) {
    const m = world.npcs.get(id);
    if (!m?.monster) continue;
    m.monster.returning = true;
    markProgress(world, m);
    m.invulnerable = true;
    m.targetId = '';
    m.windupEndsAt = 0;
    clearUnitEffects(m);
  }
}

function walk(world: World, u: SimUnit, x: number, y: number, stopAt: number, speed: number): boolean {
  const dx = x - u.x;
  const dy = y - u.y;
  const d = Math.hypot(dx, dy);
  if (d <= stopAt) return true;
  const step = Math.min((speed * TICK_MS) / 1000, d - stopAt);
  let p = moveCircle(world.grid, u, (dx / d) * step, (dy / d) * step, u.radius);
  if (world.obstacles.length) p = pushOutOfObstacles(world.grid, p.x, p.y, u.radius, world.obstacles);
  u.x = p.x;
  u.y = p.y;
  u.facing = Math.atan2(dy, dx);
  u.lastMovedAt = world.timeMs;
  return d - step <= stopAt + 1e-6;
}

/** Path followers of monsters that are walking (created on demand). */
const followers = new WeakMap<SimNpc, NavFollower>();

/** `walk` around walls: straight when the way is clear, else along a grid path. */
function walkAround(world: World, m: SimNpc, x: number, y: number, stopAt: number, speed: number): boolean {
  if (Math.hypot(x - m.x, y - m.y) <= stopAt) return true;
  let f = followers.get(m);
  if (!f) followers.set(m, (f = new NavFollower()));
  const p = f.next(world, m, { x, y });
  if (p.x === x && p.y === y) return walk(world, m, x, y, stopAt, speed);
  // the path may end next to the goal (goal hugging a wall): finish in a straight line
  if (walk(world, m, p.x, p.y, 0.5, speed)) walk(world, m, x, y, stopAt, speed);
  return Math.hypot(x - m.x, y - m.y) <= stopAt;
}

function markProgress(world: World, m: SimNpc): void {
  const info = m.monster!;
  info.progressAt = world.timeMs;
  info.progressX = m.x;
  info.progressY = m.y;
}

/** Call after a walking step: true when the monster has gone nowhere for MONSTER_STUCK_MS. */
function isStuck(world: World, m: SimNpc): boolean {
  const info = m.monster!;
  if (Math.hypot(m.x - info.progressX, m.y - info.progressY) >= MONSTER_STUCK_MIN_MOVE) {
    markProgress(world, m);
    return false;
  }
  return world.timeMs - info.progressAt >= MONSTER_STUCK_MS;
}

function nearestAggro(world: World, camp: SimCamp, m: SimNpc): SimUnit | undefined {
  let best: SimUnit | undefined;
  let bestD = Infinity;
  for (const id of camp.aggro.keys()) {
    const u = world.getUnit(id);
    if (!validAggro(u)) continue;
    const d = Math.hypot(u.x - m.x, u.y - m.y);
    if (d < bestD) {
      bestD = d;
      best = u;
    }
  }
  return best;
}

function monsterAttack(world: World, m: SimNpc, target: SimUnit): void {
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
      x: m.x,
      y: m.y,
      angle: m.facing,
      radius: BASIC_PROJECTILE_RADIUS,
      speed: attack.projectileSpeed,
      damage: m.stats.ad,
      damageType: 'physical',
      fx: attack.fx,
      kind: 'monster',
    });
  } else {
    dealDamage(world, m, target, m.stats.ad, 'physical', { basic: false, kind: 'monster' });
  }
}

/** Step 4: monster AI (see file header). */
export function jungleAiSystem(world: World): void {
  for (const camp of world.camps) {
    if (camp.alive.length === 0) continue;
    // drop attackers that are gone; nobody left → reset
    // a taunted monster fights its taunter (and the camp joins in)
    for (const id of camp.alive) {
      const m = world.npcs.get(id);
      if (!m || m.dead || m.monster?.returning) continue;
      const t = tauntSourceOf(world, m);
      if (t && validAggro(t)) camp.aggro.set(t.id, world.timeMs);
    }
    // attackers that are gone, or hide in a bush the camp cannot see into (no monster vision through bushes)
    if (camp.aggro.size > 0) {
      let watchers: SimNpc[] | undefined;
      for (const id of [...camp.aggro.keys()]) {
        const u = world.getUnit(id);
        if (!validAggro(u)) {
          camp.aggro.delete(id);
          continue;
        }
        const sinceHit = world.timeMs - camp.aggro.get(id)!;
        if (sinceHit > MONSTER_FAR_FORGET_MS && Math.hypot(u.x - camp.x, u.y - camp.y) > JUNGLE_LEASH_RANGE) {
          camp.aggro.delete(id);
          continue;
        }
        watchers ??= campWatchers(world, camp);
        if (sinceHit > MONSTER_BUSH_FORGET_MS && world.vision.hiddenInBushFrom(u, watchers, world.timeMs)) {
          camp.aggro.delete(id);
        }
      }
    }
    const engaged = camp.aggro.size > 0;
    let leashed = false;
    for (const id of camp.alive) {
      const m = world.npcs.get(id);
      const info = m?.monster;
      if (!m || !info || m.dead) continue;
      if (info.returning) {
        let home = walkAround(world, m, info.homeX, info.homeY, 0.5, m.baseStats.moveSpeed * MONSTER_RETURN_SPEED_MULT);
        if (!home && isStuck(world, m)) {
          m.x = info.homeX;
          m.y = info.homeY;
          home = true;
        }
        if (home) {
          info.returning = false;
          m.invulnerable = false;
          m.hp = m.stats.maxHp;
          m.facing = info.homeFacing;
          m.attackReadyAt = 0;
        }
        continue;
      }
      if (!engaged) {
        markProgress(world, m);
        continue;
      }
      const taunter = tauntSourceOf(world, m);
      const target = taunter && validAggro(taunter) ? taunter : nearestAggro(world, camp, m);
      if (!target) continue;
      m.targetId = target.id;
      if (edgeDistance(m, target) > m.stats.attackRange) {
        m.windupEndsAt = 0;
        if (canChase(m)) {
          walkAround(world, m, target.x, target.y, m.radius + target.radius + m.stats.attackRange - 1, m.stats.moveSpeed);
          if (isStuck(world, m)) leashed = true; // cannot reach anyone: give up instead of standing there
        } else markProgress(world, m);
      } else {
        markProgress(world, m);
        monsterAttack(world, m, target);
      }
      if (Math.hypot(m.x - camp.x, m.y - camp.y) > JUNGLE_LEASH_RANGE) leashed = true;
    }
    if (leashed) resetCamp(world, camp);
    else if (!engaged) {
      // fight over without a reset (e.g. the camp killed its attacker): go home and heal as well
      for (const id of camp.alive) {
        const m = world.npcs.get(id);
        if (m?.monster && !m.monster.returning && (m.targetId || m.hp < m.stats.maxHp || Math.hypot(m.x - m.monster.homeX, m.y - m.monster.homeY) > 1)) {
          resetCamp(world, camp);
          break;
        }
      }
    }
  }
}

/** Killer credit: summons credit their owner. */
function creditHero(world: World, killerId: string | undefined): SimHero | undefined {
  let u = killerId ? world.getUnit(killerId) : undefined;
  if (u && u.kind === 'summon') u = world.getUnit((u as SimSummon).ownerId);
  return isHero(u) ? u : undefined;
}

/** Step 11: a monster died (called by killUnit). */
export function onMonsterDeath(world: World, m: SimNpc, killerId: string | undefined): void {
  world.npcs.delete(m.id);
  const camp = campOf(world, m);
  const hero = creditHero(world, killerId);
  if (hero && m.monster) {
    hero.cs++;
    grantXp(world, hero, m.monster.xp);
    grantGold(world, hero, m.monster.gold, 'monster');
  }
  if (!camp) return;
  camp.alive = camp.alive.filter((id) => id !== m.id);
  if (camp.alive.length > 0) return;
  camp.aggro.clear();
  camp.spawnAt = world.timeMs + camp.def.respawnMs;
  if (camp.def.kind === 'boss' && hero) {
    grantTeamXp(world, hero.team, BOSS_XP_TEAM);
    world.emit({ type: 'announce', data: { kind: 'bossKilled', team: hero.team, actorId: hero.id } });
  }
  const reward = camp.def.reward;
  if (reward?.type === 'buff' && hero && !hero.dead) {
    applyTimedPassive(world, hero, reward.buffId, reward.passive, reward.durationMs);
    world.emit({ type: 'announce', data: { kind: 'buffTaken', team: hero.team, actorId: hero.id, targetId: reward.buffId } });
  }
  // Boss reward: the killing team gets a Rift Herald pushing a lane (minions.ts).
  if (reward?.type === 'herald' && hero) spawnHerald(world, hero.team, reward.heraldStats, reward.durationMs);
}
