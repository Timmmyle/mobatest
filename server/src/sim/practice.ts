/*
 * Practice mode ("Huấn luyện"): one player against one enemy hero on the normal map.
 *  - the player shops for free, anywhere (systems/shop.ts reads World.practice); nobody earns XP,
 *    levels are chosen (1..MAX_LEVEL) for both heroes;
 *  - the enemy stands still where it was put, or fights as a normal bot (mid lane);
 *  - minion waves are off until switched on; respawns are short and bring a hero back to its spot.
 * The room calls handle() between two ticks and afterStep() right after World.step().
 */
import { HEROES, MAX_LEVEL, type PracticeMsg, type Team, type Vec2 } from '@rift/shared';
import type { SimHero } from './types';
import type { World } from './World';

export const PRACTICE_RESPAWN_MS = 3_000;
/** Distance between the two heroes at the start and after "bring the enemy here". */
export const PRACTICE_GAP = 220;

export class PracticeMode {
  /** The enemy plays as a bot (otherwise it stands still). */
  fight = false;
  playerId = '';
  enemyId = '';
  private seq = 0;
  /** Where the player / the still enemy (re)appear. */
  private readonly homes = new Map<string, Vec2>();
  private readonly wasDead = new Set<string>();
  /** Heroes to fill up after the next step (item HP is only known once the stats were recomputed). */
  private readonly refill = new Set<string>();

  constructor(private readonly world: World) {
    world.practice = true;
    world.setMinions(false);
  }

  get minions(): boolean {
    return this.world.minionsEnabled;
  }

  /** The player's hero just joined: both heroes start face to face in the middle of the mid lane. */
  start(player: SimHero, enemyHeroId: string): SimHero {
    this.playerId = player.id;
    const mid = this.world.map.lanes.find((l) => l.id === 'mid') ?? this.world.map.lanes[0];
    const path = mid?.waypoints[player.team];
    const c = path?.length ? centre(path) : { x: this.world.widthPx / 2, y: this.world.heightPx / 2 };
    const dir = this.world.spawnFacing(player.team);
    const off = PRACTICE_GAP / 2;
    this.place(player, { x: c.x - Math.cos(dir) * off, y: c.y - Math.sin(dir) * off }, dir);
    return this.spawnEnemy(enemyHeroId, { x: c.x + Math.cos(dir) * off, y: c.y + Math.sin(dir) * off }, 1);
  }

  /** Adds the enemy hero (the previous one must be gone). */
  private spawnEnemy(heroId: string, at: Vec2, level: number): SimHero {
    const player = this.world.heroes.get(this.playerId)!;
    const team: Team = player.team === 'blue' ? 'red' : 'blue';
    const enemy = this.world.addHero({ id: `practice_${++this.seq}`, team, heroId, name: HEROES[heroId]?.name ?? heroId });
    this.enemyId = enemy.id;
    if (level > 1) this.world.setLevel(enemy, level);
    this.refill.add(enemy.id);
    this.place(enemy, at, Math.atan2(player.y - at.y, player.x - at.x));
    if (this.fight) this.world.addBot(enemy.id, { lane: 'mid' });
    return enemy;
  }

  /** Swaps the enemy for another hero at the same place and level. `remove` drops the old one everywhere. */
  changeEnemy(heroId: string, remove: (id: string) => void): SimHero | null {
    const old = this.world.heroes.get(this.enemyId);
    if (!old || !HEROES[heroId] || old.def?.id === heroId) return null;
    const at = old.dead ? (this.homes.get(old.id) ?? { x: old.x, y: old.y }) : { x: old.x, y: old.y };
    remove(old.id);
    this.homes.delete(old.id);
    this.wasDead.delete(old.id);
    this.refill.delete(old.id);
    return this.spawnEnemy(heroId, at, old.level);
  }

  /** Applies a raw request (everything except 'enemyHero', which the room does with changeEnemy). */
  handle(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as PracticeMsg;
    const player = this.world.heroes.get(this.playerId);
    const enemy = this.world.heroes.get(this.enemyId);
    if (!player || !enemy) return;
    switch (msg.type) {
      case 'level':
        if (msg.who === 'me') this.setLevel(player, msg.level);
        else if (msg.who === 'enemy') this.setLevel(enemy, msg.level);
        break;
      case 'fight':
        this.fight = msg.on === true;
        if (this.fight) this.world.addBot(enemy.id, { lane: 'mid' });
        else {
          this.world.releaseBot(enemy.id);
          if (!enemy.dead) this.homes.set(enemy.id, { x: enemy.x, y: enemy.y });
        }
        break;
      case 'minions':
        this.world.setMinions(msg.on === true);
        break;
      case 'bring': {
        const at = { x: player.x + Math.cos(player.facing) * PRACTICE_GAP, y: player.y + Math.sin(player.facing) * PRACTICE_GAP };
        this.place(enemy, at, Math.atan2(player.y - at.y, player.x - at.x));
        this.refresh(enemy);
        break;
      }
      case 'restore':
        this.refresh(player);
        this.refresh(enemy);
        break;
    }
  }

  /** After World.step(): short respawns, back to the own spot, pending refills. */
  afterStep(): void {
    for (const id of [this.playerId, this.enemyId]) {
      const hero = this.world.heroes.get(id);
      if (!hero) continue;
      if (hero.dead) {
        this.wasDead.add(id);
        hero.respawnAt = Math.min(hero.respawnAt, this.world.timeMs + PRACTICE_RESPAWN_MS);
        continue;
      }
      if (this.wasDead.delete(id)) {
        const home = this.homes.get(id);
        if (home && !this.world.bots.has(id)) this.world.devTeleport(id, home);
      }
      if (this.refill.delete(id)) hero.hp = hero.stats.maxHp;
    }
  }

  private setLevel(hero: SimHero, level: unknown): void {
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > MAX_LEVEL) return;
    // Going down gives every point back: the old ranks may not be allowed at the new level.
    if (level < hero.level) hero.skillRanks = [0, 0, 0];
    this.world.setLevel(hero, level);
    this.refresh(hero);
  }

  /** Full HP and all skills ready; a dead hero comes back on the next tick. */
  private refresh(hero: SimHero): void {
    this.world.devResetCooldowns(hero.id);
    if (hero.dead) hero.respawnAt = this.world.timeMs;
    this.refill.add(hero.id);
  }

  private place(hero: SimHero, at: Vec2, facing: number): void {
    if (hero.dead) {
      this.homes.set(hero.id, at);
      return;
    }
    this.world.devTeleport(hero.id, at);
    hero.facing = facing;
    this.homes.set(hero.id, { x: hero.x, y: hero.y });
  }
}

/** Point halfway along a path. */
function centre(path: readonly Vec2[]): Vec2 {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.y - path[i - 1]!.y);
  let left = total / 2;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!;
    const b = path[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len >= left && len > 0) return { x: a.x + ((b.x - a.x) * left) / len, y: a.y + ((b.y - a.y) * left) / len };
    left -= len;
  }
  return path[path.length - 1]!;
}
