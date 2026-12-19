import { Room, type Client } from '@colyseus/core';
import { StateView } from '@colyseus/schema';
import {
  C2S,
  HEROES,
  ITEM_SLOTS,
  MAX_PLAYERS,
  START_GOLD,
  TEAM_SIZE,
  TICK_RATE,
  TICK_MS,
  type HeroDef,
  type JoinOptions,
  type Team,
} from '@rift/shared';
import { HERO_POS_TAG, HeroState, MatchState, ProjectileState, StatusState, UnitState, ZoneState } from '../schema';
import {
  World,
  canMove,
  hasStatus,
  isHeroClass,
  resolveMap,
  totalShield,
  type SimHero,
  type SimProjectile,
  type SimSkillShot,
  type SimUnit,
  type SimZone,
} from '../sim';

/** Room creation options (first joinOrCreate options also land here). */
export interface MatchRoomOptions extends JoinOptions {
  /** MapDef.id; unknown/missing → DEFAULT_MAP. 'test' = small fixture map. */
  mapId?: string;
  /** Match RNG seed; default random. */
  seed?: number;
}

/** Dev commands (devTeleport / devSetLevel / devResetCooldowns) are refused in production. */
export const DEV_COMMANDS_ENABLED = process.env.NODE_ENV !== 'production';

/** Statuses as shown on the client: one icon per type (longest), plus untargetable while leaping. */
function statusList(u: SimUnit, now: number): { type: string; endsAt: number }[] {
  const out: { type: string; endsAt: number }[] = [];
  for (const s of u.statuses) {
    const e = out.find((o) => o.type === s.type);
    if (e) e.endsAt = Math.max(e.endsAt, s.endsAt);
    else out.push({ type: s.type, endsAt: s.endsAt });
  }
  if (u.motion?.untargetable && !out.some((o) => o.type === 'untargetable')) out.push({ type: 'untargetable', endsAt: now + TICK_MS });
  return out;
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
  /** Last synced status signature per unit id (avoid rebuilding schema arrays every tick). */
  private statusSig = new Map<string, string>();
  /** Same for timed buffs. */
  private buffSig = new Map<string, string>();
  /** Players joined so far (default hero rotation). */
  private joinCount = 0;
  /** Server-side bots wanted: 'fill' = keep 3v3, N = up to N bots (JoinOptions.bots / fillBots). */
  private botTarget: number | 'fill' = 0;
  private botSeq = 0;
  /** Per client (sessionId): hero ids whose position (HERO_POS_TAG) its StateView currently holds. */
  private seen = new Map<string, Set<string>>();

  override onCreate(options: MatchRoomOptions = {}): void {
    // A bot match belongs to the player who created it: keep it out of public matchmaking,
    // so "play online" (joinOrCreate) never lands in someone else's bot game.
    if (options.fillBots === true) void this.setPrivate(true);
    const map = resolveMap(options.mapId);
    const seed =
      typeof options.seed === 'number' && Number.isFinite(options.seed)
        ? options.seed >>> 0
        : (Math.random() * 0xffffffff) >>> 0;
    this.world = new World({ map, seed, heroDefs: HEROES as Readonly<Record<string, HeroDef>> });

    this.applyBotOptions(options);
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
    this.onMessage(C2S.cast, (client, msg: unknown) => {
      this.world.enqueueCast(heroIdOf(client.sessionId), msg);
    });
    this.onMessage(C2S.levelSkill, (client, msg: unknown) => {
      this.world.enqueueLevelSkill(heroIdOf(client.sessionId), msg);
    });
    if (DEV_COMMANDS_ENABLED) {
      this.onMessage(C2S.devTeleport, (client, msg: unknown) => {
        this.world.devTeleport(heroIdOf(client.sessionId), msg);
      });
      this.onMessage(C2S.devSetLevel, (client, msg: unknown) => {
        this.world.devSetLevel(heroIdOf(client.sessionId), msg);
      });
      this.onMessage(C2S.devResetCooldowns, (client) => {
        this.world.devResetCooldowns(heroIdOf(client.sessionId));
      });
    }
    // recall / buy / sell / selectHero (and dev commands in production): later milestones.
    // Until then they are ignored silently (no "no handler" log spam).
    this.onMessage('*', () => {});

    this.setFixedTimestep(() => this.update(), TICK_RATE);
  }

  override onJoin(client: Client, options?: JoinOptions): void {
    this.applyBotOptions(options);
    // full of heroes: a real player takes a bot's seat (preferably on the team they asked for)
    if (this.world.heroes.size >= MAX_PLAYERS) this.removeBot(options?.team);
    const team = this.pickTeam(options?.team);
    const name = typeof options?.name === 'string' && options.name ? options.name.slice(0, 24) : `Player ${this.clients.length}`;
    const heroClass = isHeroClass(options?.devClass) ? options.devClass : undefined;
    let heroId = typeof options?.heroId === 'string' && HEROES[options.heroId] ? options.heroId : '';
    // No (valid) hero picked and no dev class: give a real hero (with skills) instead of a skill-less
    // dev hero, rotating through the roster. Replaced by the hero-select phase in M6.
    if (!heroId && options?.devClass === undefined) heroId = defaultHeroId(this.joinCount);
    this.joinCount++;
    const sim = this.world.addHero({ id: heroIdOf(client.sessionId), team, heroId, name, ...(heroClass ? { heroClass } : {}) });
    this.addHeroState(sim, client.sessionId, false);
    this.rebalanceBots();
    client.view = new StateView();
    this.seen.set(client.sessionId, new Set());
    this.syncViews(); // before the first full state is sent
  }

  override onLeave(client: Client): void {
    // Reconnect hold (RECONNECT_HOLD_MS) comes in M6.
    this.removeHeroEverywhere(heroIdOf(client.sessionId));
    this.seen.delete(client.sessionId);
    this.rebalanceBots();
  }

  // ── bots (T6.1) ──

  private applyBotOptions(o: JoinOptions | undefined): void {
    if (!o) return;
    if (o.fillBots === true) this.botTarget = 'fill';
    else if (this.botTarget !== 'fill' && typeof o.bots === 'number' && Number.isFinite(o.bots) && o.bots > 0) {
      this.botTarget = Math.max(this.botTarget, Math.min(MAX_PLAYERS, Math.floor(o.bots)));
    }
  }

  private teamCounts(): Record<Team, number> {
    const c: Record<Team, number> = { blue: 0, red: 0 };
    for (const h of this.world.heroes.values()) c[h.team]++;
    return c;
  }

  /** Adds / removes bots so that bots = wanted (capped by free seats), keeping teams balanced. */
  private rebalanceBots(): void {
    if (this.botTarget === 0 && this.world.bots.size === 0) return;
    const humans = this.world.heroes.size - this.world.bots.size;
    const free = Math.max(0, MAX_PLAYERS - humans);
    const want = this.botTarget === 'fill' ? free : Math.min(this.botTarget, free);
    while (this.world.bots.size > want) {
      const c = this.teamCounts();
      if (!this.removeBot(c.blue > c.red ? 'blue' : c.red > c.blue ? 'red' : undefined)) break;
    }
    while (this.world.bots.size < want) {
      const c = this.teamCounts();
      const team: Team = c.blue <= c.red ? 'blue' : 'red';
      if (c[team] >= TEAM_SIZE) break;
      this.addBotHero(team);
    }
  }

  /** Removes one bot (from `team` when it has one; the most recent first). Returns false when there is none. */
  private removeBot(team?: Team): boolean {
    const bots: SimHero[] = [];
    for (const id of this.world.bots.keys()) {
      const h = this.world.heroes.get(id);
      if (h) bots.push(h);
    }
    const pick = [...bots].reverse().find((h) => !team || h.team === team) ?? bots[bots.length - 1];
    if (!pick) return false;
    this.removeHeroEverywhere(pick.id);
    return true;
  }

  /** New bot hero: rotates through HEROES (sorted ids), avoiding heroes its team already has. */
  private addBotHero(team: Team): void {
    const n = ++this.botSeq;
    const id = `bot_${n}`;
    const ids = Object.keys(HEROES).sort();
    const used = new Set<string>();
    for (const h of this.world.heroes.values()) if (h.team === team && h.def) used.add(h.def.id);
    let heroId = ids.length ? ids[n % ids.length]! : '';
    for (let i = 0; i < ids.length; i++) {
      const cand = ids[(n + i) % ids.length]!;
      if (!used.has(cand)) {
        heroId = cand;
        break;
      }
    }
    const name = HEROES[heroId]?.name ?? heroId;
    const sim = this.world.addHero({ id, team, heroId, name });
    this.world.addBot(id);
    this.addHeroState(sim, '', true);
  }

  private removeHeroEverywhere(id: string): void {
    this.world.removeHero(id);
    this.state.heroes.delete(id);
    for (const set of this.seen.values()) set.delete(id);
    this.statusSig.delete(id);
    this.buffSig.delete(id);
  }

  private addHeroState(sim: SimHero, sessionId: string, isBot: boolean): void {
    const hero = new HeroState();
    hero.id = sim.id;
    hero.sessionId = sessionId;
    hero.kind = 'hero';
    hero.name = sim.name;
    hero.defId = sim.defId;
    hero.heroId = sim.def?.id ?? '';
    hero.team = sim.team;
    hero.isBot = isBot;
    hero.gold = START_GOLD; // overwritten by syncHero (sim.gold starts at START_GOLD)
    for (let i = 0; i < 3; i++) {
      hero.skillRanks.push(0);
      hero.cooldownEnds.push(0);
    }
    for (let i = 0; i < ITEM_SLOTS; i++) hero.items.push('');
    this.syncHero(hero, sim);
    this.state.heroes.set(hero.id, hero);
  }

  private update(): void {
    // once the ended state has been synced there is nothing left to do (step() is a no-op too)
    const wasEnded = this.world.phase === 'ended' && this.state.phase === 'ended';
    this.world.step();
    if (wasEnded) return;
    this.state.phase = this.world.phase;
    this.state.winner = this.world.winner;
    this.state.tick = this.world.tick;
    this.state.timeMs = this.world.timeMs;
    for (const sim of this.world.heroes.values()) {
      const hero = this.state.heroes.get(sim.id);
      if (hero) this.syncHero(hero, sim);
    }
    this.syncUnits();
    this.syncProjectiles();
    this.syncZones();
    this.syncViews();
    // Patch first, then the tick's events: a client never gets e.g. a death event before the state
    // that shows it (the regular patch interval keeps running; extra patches without changes send nothing).
    this.broadcastPatch();
    for (const e of this.world.drainEvents()) {
      if (e.onlyTo) {
        const sid = e.onlyTo.startsWith('hero_') ? e.onlyTo.slice(5) : e.onlyTo;
        this.clients.getById(sid)?.send(e.type, e.data);
      } else this.broadcast(e.type, e.data);
    }
  }

  /**
   * Per-client visibility of hero positions (x / y / facing carry HERO_POS_TAG): a client sees its
   * own team always, enemies unless they are stealthed. Hidden enemies keep their entry in
   * state.heroes (name, hp, K/D/A...) but their position fields are withheld from that client.
   * M5 (fog of war) extends the rule here.
   */
  private syncViews(): void {
    for (const client of this.clients) {
      const view = client.view;
      const seen = this.seen.get(client.sessionId);
      if (!view || !seen) continue;
      const team = this.world.heroes.get(heroIdOf(client.sessionId))?.team;
      for (const sim of this.world.heroes.values()) {
        const hs = this.state.heroes.get(sim.id);
        if (!hs) continue;
        const visible = sim.team === team || !hasStatus(sim, 'stealth');
        if (visible === seen.has(sim.id)) continue;
        if (visible) {
          view.add(hs, HERO_POS_TAG);
          seen.add(sim.id);
        } else {
          view.remove(hs, HERO_POS_TAG);
          seen.delete(sim.id);
        }
      }
    }
  }

  /** World → schema for one hero. */
  private syncHero(hero: HeroState, sim: SimHero): void {
    this.syncUnitFields(hero, sim);
    hero.level = sim.level;
    hero.xp = sim.xp;
    hero.gold = sim.gold;
    // 0 while WASD cannot move the hero (stun, root, cast time, dash...): client prediction stands still
    hero.moveSpeed = sim.dead || canMove(sim) ? sim.stats.moveSpeed : 0;
    hero.lastInputSeq = sim.lastInputSeq;
    hero.attackTargetId = sim.attackTargetId;
    hero.attackingAt = sim.attackingAt;
    hero.respawnAt = sim.respawnAt;
    hero.kills = sim.kills;
    hero.deaths = sim.deaths;
    hero.assists = sim.assists;
    hero.skillPoints = sim.skillPoints;
    for (let i = 0; i < 3; i++) {
      if (hero.skillRanks[i] !== sim.skillRanks[i]) hero.skillRanks[i] = sim.skillRanks[i]!;
      if (hero.cooldownEnds[i] !== sim.cooldownEnds[i]) hero.cooldownEnds[i] = sim.cooldownEnds[i]!;
    }
    hero.castingUntil = sim.casting ? sim.casting.endsAt : 0;
    hero.castingSlot = sim.casting ? sim.casting.slot : 0;
    hero.channelUntil = sim.channel ? sim.channel.endsAt : 0;
  }

  private syncUnitFields(u: UnitState | HeroState, sim: SimUnit): void {
    u.x = sim.x;
    u.y = sim.y;
    u.facing = sim.facing;
    u.radius = sim.radius;
    u.hp = sim.hp;
    u.maxHp = sim.stats.maxHp;
    u.dead = sim.dead;
    u.shield = totalShield(sim);
    u.invulnerable = sim.invulnerable;
    const bsig = sim.timedPassives.map((b) => `${b.buffId}:${b.endsAt}`).join('|');
    if (this.buffSig.get(sim.id) !== bsig) {
      this.buffSig.set(sim.id, bsig);
      u.buffs.clear();
      for (const b of sim.timedPassives) {
        const st = new StatusState();
        st.type = b.buffId;
        st.endsAt = b.endsAt;
        u.buffs.push(st);
      }
    }
    const list = statusList(sim, this.world.timeMs);
    const sig = list.map((s) => `${s.type}:${s.endsAt}`).join('|');
    if (this.statusSig.get(sim.id) !== sig) {
      this.statusSig.set(sim.id, sig);
      u.statuses.clear();
      for (const s of list) {
        const st = new StatusState();
        st.type = s.type;
        st.endsAt = s.endsAt;
        u.statuses.push(st);
      }
    }
  }

  /** Non-hero units (summons, structures, monsters) → MatchState.units. Dead structures stay (ruins). */
  private syncUnits(): void {
    const summons = this.world.summons;
    const npcs = this.world.npcs;
    for (const id of [...this.state.units.keys()]) {
      if (!summons.has(id) && !npcs.has(id)) {
        this.state.units.delete(id);
        this.statusSig.delete(id);
        this.buffSig.delete(id);
      }
    }
    for (const n of npcs.values()) {
      let us = this.state.units.get(n.id);
      if (!us) {
        us = new UnitState();
        us.id = n.id;
        us.kind = n.kind;
        us.defId = n.defId;
        us.team = n.team;
        this.state.units.set(n.id, us);
      }
      this.syncUnitFields(us, n);
      us.attackingAt = n.attackingAt;
      us.targetId = n.targetId;
    }
    for (const s of summons.values()) {
      let us = this.state.units.get(s.id);
      if (!us) {
        us = new UnitState();
        us.id = s.id;
        us.kind = s.kind;
        us.defId = s.defId;
        us.team = s.team;
        this.state.units.set(s.id, us);
      }
      this.syncUnitFields(us, s);
      us.attackingAt = s.attackingAt;
    }
  }

  private syncProjectiles(): void {
    const basic = this.world.projectiles;
    const shots = this.world.skillShots;
    for (const id of [...this.state.projectiles.keys()]) {
      if (!basic.has(id) && !shots.has(id)) this.state.projectiles.delete(id);
    }
    for (const p of basic.values()) this.syncProjectile(p, '');
    for (const p of shots.values()) this.syncProjectile(p, p.skillId);
  }

  private syncProjectile(p: SimProjectile | SimSkillShot, skillId: string): void {
    let ps = this.state.projectiles.get(p.id);
    if (!ps) {
      ps = new ProjectileState();
      ps.id = p.id;
      ps.ownerId = p.ownerId;
      ps.team = p.team;
      ps.radius = 'radius' in p ? p.radius : p.action.radius;
      ps.fx = p.fx;
      ps.skillId = skillId;
      this.state.projectiles.set(p.id, ps);
    }
    ps.x = p.x;
    ps.y = p.y;
    ps.angle = 'angle' in p ? p.angle : Math.atan2(p.dy, p.dx);
  }

  private syncZones(): void {
    const live = this.world.zones;
    for (const id of [...this.state.zones.keys()]) if (!live.has(id)) this.state.zones.delete(id);
    for (const z of live.values()) {
      let zs = this.state.zones.get(z.id);
      if (!zs) {
        zs = new ZoneState();
        zs.id = z.id;
        zs.ownerId = z.ownerId;
        zs.team = z.team;
        zs.skillId = z.skillId;
        const shape = z.action.shape;
        zs.shape = shape.type;
        if (shape.type === 'circle') zs.radius = shape.radius;
        else {
          zs.length = shape.length;
          zs.width = shape.width;
        }
        zs.endsAt = z.endsAt;
        zs.fx = z.action.fx ?? '';
        zs.hidden = !!z.action.hiddenFromEnemies;
        this.state.zones.set(z.id, zs);
      }
      syncZone(zs, z);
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

/** Hero given to a player who picked none: rotates through HEROES (sorted ids). */
export function defaultHeroId(joinIndex: number): string {
  const ids = Object.keys(HEROES).sort();
  return ids.length ? ids[joinIndex % ids.length]! : '';
}

export function heroIdOf(sessionId: string): string {
  return `hero_${sessionId}`;
}

function syncZone(zs: ZoneState, z: SimZone): void {
  zs.x = z.x;
  zs.y = z.y;
  zs.angle = z.angle;
  zs.armed = z.armed;
}
