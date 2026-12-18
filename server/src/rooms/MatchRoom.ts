import { Room, type Client } from '@colyseus/core';
import {
  C2S,
  ITEM_SLOTS,
  MAX_PLAYERS,
  START_GOLD,
  TEAM_SIZE,
  TICK_RATE,
  TICK_MS,
  type JoinOptions,
  type Team,
} from '@rift/shared';
import { HeroState, MatchState, ProjectileState } from '../schema';
import { World, isHeroClass, resolveMap, type SimHero, type SimProjectile } from '../sim';

/** Room creation options (first joinOrCreate options also land here). */
export interface MatchRoomOptions extends JoinOptions {
  /** MapDef.id; unknown/missing → DEFAULT_MAP. 'test' = small fixture map. */
  mapId?: string;
  /** Match RNG seed; default random. */
  seed?: number;
}

/**
 * Thin Colyseus shell around sim/World: messages → world.enqueue*, fixed 20 Hz step → schema.
 * No game logic here.
 */
export class MatchRoom extends Room<{ state: MatchState }> {
  override maxClients = MAX_PLAYERS;
  /** Flood guard: 20 inputs/s + clicks/casts fit easily; beyond this the client is dropped. */
  override maxMessagesPerSecond = 120;

  world!: World;

  override onCreate(options: MatchRoomOptions = {}): void {
    const map = resolveMap(options.mapId);
    const seed =
      typeof options.seed === 'number' && Number.isFinite(options.seed)
        ? options.seed >>> 0
        : (Math.random() * 0xffffffff) >>> 0;
    this.world = new World({ map, seed });

    this.state = new MatchState();
    this.state.phase = 'playing';
    this.state.mapId = map.id;
    this.patchRate = TICK_MS;

    this.onMessage(C2S.input, (client, msg: unknown) => {
      this.world.enqueueInput(heroIdOf(client.sessionId), msg);
    });
    this.onMessage(C2S.attack, (client, msg: unknown) => {
      this.world.enqueueAttack(heroIdOf(client.sessionId), msg);
    });
    this.onMessage(C2S.stopAttack, (client) => {
      this.world.enqueueStopAttack(heroIdOf(client.sessionId));
    });
    // cast / levelSkill / recall / buy / sell / selectHero: handled from M3 on.
    // Until then they are ignored silently (no "no handler" log spam).
    this.onMessage('*', () => {});

    this.setFixedTimestep(() => this.update(), TICK_RATE);
  }

  override onJoin(client: Client, options?: JoinOptions): void {
    const team = this.pickTeam(options?.team);
    const name = typeof options?.name === 'string' && options.name ? options.name.slice(0, 24) : `Player ${this.clients.length}`;
    const heroId = typeof options?.heroId === 'string' ? options.heroId : '';
    const heroClass = isHeroClass(options?.devClass) ? options.devClass : undefined;
    const sim = this.world.addHero({ id: heroIdOf(client.sessionId), team, heroId, name, ...(heroClass ? { heroClass } : {}) });

    const hero = new HeroState();
    hero.id = sim.id;
    hero.sessionId = client.sessionId;
    hero.kind = 'hero';
    hero.name = name;
    hero.defId = sim.defId;
    hero.team = team;
    hero.gold = START_GOLD;
    hero.skillPoints = 1;
    for (let i = 0; i < 3; i++) {
      hero.skillRanks.push(0);
      hero.cooldownEnds.push(0);
    }
    for (let i = 0; i < ITEM_SLOTS; i++) hero.items.push('');
    syncHero(hero, sim);
    this.state.heroes.set(hero.id, hero);
  }

  override onLeave(client: Client): void {
    // Reconnect hold (RECONNECT_HOLD_MS) comes in M6.
    const id = heroIdOf(client.sessionId);
    this.world.removeHero(id);
    this.state.heroes.delete(id);
  }

  private update(): void {
    this.world.step();
    this.state.tick = this.world.tick;
    this.state.timeMs = this.world.timeMs;
    for (const sim of this.world.heroes.values()) {
      const hero = this.state.heroes.get(sim.id);
      if (hero) syncHero(hero, sim);
    }
    this.syncProjectiles();
    for (const e of this.world.drainEvents()) this.broadcast(e.type, e.data);
  }

  private syncProjectiles(): void {
    const live = this.world.projectiles;
    for (const id of [...this.state.projectiles.keys()]) {
      if (!live.has(id)) this.state.projectiles.delete(id);
    }
    for (const p of live.values()) {
      let ps = this.state.projectiles.get(p.id);
      if (!ps) {
        ps = new ProjectileState();
        ps.id = p.id;
        ps.ownerId = p.ownerId;
        ps.team = p.team;
        ps.radius = p.radius;
        ps.fx = p.fx;
        this.state.projectiles.set(p.id, ps);
      }
      syncProjectile(ps, p);
    }
  }

  private pickTeam(preferred?: Team): Team {
    let blue = 0;
    let red = 0;
    for (const h of this.world.heroes.values()) {
      if (h.team === 'blue') blue++;
      else red++;
    }
    if (preferred === 'blue' && blue < TEAM_SIZE) return 'blue';
    if (preferred === 'red' && red < TEAM_SIZE) return 'red';
    return blue <= red ? 'blue' : 'red';
  }
}

export function heroIdOf(sessionId: string): string {
  return `hero_${sessionId}`;
}

/** World → schema for one hero (only fields the sim owns so far). */
function syncHero(hero: HeroState, sim: SimHero): void {
  hero.x = sim.x;
  hero.y = sim.y;
  hero.facing = sim.facing;
  hero.radius = sim.radius;
  hero.hp = sim.hp;
  hero.maxHp = sim.stats.maxHp;
  hero.dead = sim.dead;
  hero.level = sim.level;
  hero.moveSpeed = sim.stats.moveSpeed;
  hero.lastInputSeq = sim.lastInputSeq;
  hero.attackTargetId = sim.attackTargetId;
  hero.attackingAt = sim.attackingAt;
  hero.respawnAt = sim.respawnAt;
  hero.kills = sim.kills;
  hero.deaths = sim.deaths;
  hero.assists = sim.assists;
}

function syncProjectile(ps: ProjectileState, p: SimProjectile): void {
  ps.x = p.x;
  ps.y = p.y;
  ps.angle = p.angle;
}
