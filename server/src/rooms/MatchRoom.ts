import { Room, type Client } from '@colyseus/core';
import { StateView } from '@colyseus/schema';
import {
  C2S,
  HEROES,
  ITEM_SLOTS,
  MAX_PLAYERS,
  RECONNECT_HOLD_MS,
  START_GOLD,
  TEAM_SIZE,
  TICK_RATE,
  TICK_MS,
  type HeroDef,
  type JoinOptions,
  type LobbyBotMsg,
  type LobbySetTeamMsg,
  type LobbyStartMsg,
  type PracticeMsg,
  type ServerEvents,
  type Team,
} from '@rift/shared';
import { HERO_POS_TAG, HeroState, MatchState, ProjectileState, StatusState, UnitState, ZoneState } from '../schema';
import {
  PracticeMode,
  World,
  canMove,
  hasStatus,
  isHeroClass,
  resolveMap,
  totalShield,
  type SimHero,
  type SimProjectile,
  type SimSkillShot,
  type SimEvent,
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

/** What one client's StateView currently holds (ids), per collection. */
interface Seen {
  /** Heroes whose HERO_POS_TAG fields the view holds. */
  heroes: Set<string>;
  units: Set<string>;
  zones: Set<string>;
  projectiles: Set<string>;
}

function newSeen(): Seen {
  return { heroes: new Set(), units: new Set(), zones: new Set(), projectiles: new Set() };
}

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
  /** Practice room only (JoinOptions.practice). */
  practice: PracticeMode | null = null;
  /** Last synced status signature per unit id (avoid rebuilding schema arrays every tick). */
  private statusSig = new Map<string, string>();
  /** Same for timed buffs. */
  private buffSig = new Map<string, string>();
  /** Players joined so far (default hero rotation). */
  private joinCount = 0;
  /** Server-side bots wanted: 'fill' = keep teams full, N = up to N bots (JoinOptions.bots / fillBots). */
  private botTarget: number | 'fill' = 0;
  private botSeq = 0;
  /** Per client (sessionId): what its StateView currently holds (fog of war, see syncViews). */
  private seen = new Map<string, Seen>();
  /**
   * Heroes of dropped players waiting for a reconnection (RECONNECT_HOLD_MS): a bot plays them
   * meanwhile (they are in world.bots but are not counted as bots for the fill).
   */
  private held = new Set<string>();
  /** Reconnection window (ms). Tests shorten it; players cannot change it. */
  static reconnectHoldMs = RECONNECT_HOLD_MS;
  /** Monitoring: duration (ms) of the last syncViews() and of the last whole room update. */
  lastSyncViewsMs = 0;
  lastUpdateMs = 0;

  override onCreate(options: MatchRoomOptions = {}): void {
    // A bot match belongs to the player who created it: keep it out of public matchmaking,
    // so "play online" (joinOrCreate) never lands in someone else's bot game.
    if (options.fillBots === true || options.lobby === true || options.practice === true) void this.setPrivate(true);
    // Custom room: a short code friends can type (joinById), and a lobby until the host starts.
    const lobby = options.lobby === true && options.practice !== true;
    if (lobby) this.roomId = roomCode();
    const map = resolveMap(options.mapId);
    const seed =
      typeof options.seed === 'number' && Number.isFinite(options.seed)
        ? options.seed >>> 0
        : (Math.random() * 0xffffffff) >>> 0;
    this.world = new World({ map, seed, heroDefs: HEROES as Readonly<Record<string, HeroDef>> });

    if (options.practice === true) {
      this.maxClients = 1;
      this.practice = new PracticeMode(this.world);
    }
    this.applyBotOptions(options);
    this.state = new MatchState();
    this.state.practice = this.practice !== null;
    this.state.phase = lobby ? 'lobby' : 'playing';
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
    this.onMessage(C2S.recall, (client) => {
      this.world.enqueueRecall(heroIdOf(client.sessionId));
    });
    this.onMessage(C2S.buy, (client, msg: unknown) => {
      this.world.enqueueBuy(heroIdOf(client.sessionId), msg);
    });
    this.onMessage(C2S.sell, (client, msg: unknown) => {
      this.world.enqueueSell(heroIdOf(client.sessionId), msg);
    });
    this.onMessage(C2S.practice, (_client, msg: unknown) => this.onPractice(msg));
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
    this.onMessage(C2S.lobbyAddBot, (client, msg: unknown) => {
      const team = teamOf(msg as LobbyBotMsg);
      if (!this.isHostInLobby(client) || !team) return;
      if (this.world.heroes.size >= MAX_PLAYERS || this.teamCounts()[team] >= TEAM_SIZE) return;
      this.addBotHero(team);
      this.botTarget = this.botCount();
      this.afterLobbyChange();
    });
    this.onMessage(C2S.lobbyRemoveBot, (client, msg: unknown) => {
      const team = teamOf(msg as LobbyBotMsg);
      if (!this.isHostInLobby(client) || !team) return;
      if (!this.hasBotOn(team)) return;
      this.removeBot(team);
      this.botTarget = this.botCount();
      this.afterLobbyChange();
    });
    this.onMessage(C2S.lobbySetTeam, (client, msg: unknown) => {
      const team = teamOf(msg as LobbySetTeamMsg);
      if (this.state.phase !== 'lobby' || !team) return;
      this.moveToTeam(heroIdOf(client.sessionId), team);
    });
    this.onMessage(C2S.lobbyStart, (client, msg: unknown) => {
      if (!this.isHostInLobby(client)) return;
      if ((msg as LobbyStartMsg | undefined)?.fillBots === true) this.botTarget = 'fill';
      this.rebalanceBots();
      this.state.phase = 'playing';
      this.afterLobbyChange();
    });
    // selectHero (and dev commands in production): later milestones.
    // Until then they are ignored silently (no "no handler" log spam).
    this.onMessage('*', () => {});

    this.setFixedTimestep(() => this.update(), TICK_RATE);
  }

  override onJoin(client: Client, options?: JoinOptions): void {
    this.applyBotOptions(options);
    if (this.state.phase === 'lobby' && !this.state.hostId) this.state.hostId = client.sessionId;
    const name = typeof options?.name === 'string' && options.name ? options.name.slice(0, 24) : `Player ${this.clients.length}`;
    const heroClass = isHeroClass(options?.devClass) ? options.devClass : undefined;
    let heroId = typeof options?.heroId === 'string' && HEROES[options.heroId] ? options.heroId : '';
    // No (valid) hero picked and no dev class: give a real hero (with skills) instead of a skill-less
    // dev hero, rotating through the roster. Replaced by the hero-select phase in M6.
    if (!heroId && options?.devClass === undefined) heroId = defaultHeroId(this.joinCount);
    this.joinCount++;
    // no hero twice in a team (GAME_DESIGN §7): another team if possible, else another hero for the player
    const team = this.pickTeam(options?.team, heroId);
    if (this.playerHas(team, heroId)) heroId = this.freeHeroLike(team, heroId);
    // a real player takes a bot's seat in a full team, and always the seat of a bot playing the same hero
    const twin = this.botWith(team, heroId);
    const full = this.teamCounts()[team] >= TEAM_SIZE;
    if (twin) this.removeHeroEverywhere(twin);
    else if (full) this.removeBot(team);
    const sim = this.world.addHero({ id: heroIdOf(client.sessionId), team, heroId, name, ...(heroClass ? { heroClass } : {}) });
    this.addHeroState(sim, client.sessionId, false);
    if (twin && !full) this.addBotHero(team); // same number of bots, with another hero
    if (this.practice) {
      const enemy = this.practice.start(sim, defaultEnemy(heroId));
      this.addHeroState(enemy, '', true);
      this.syncHero(this.state.heroes.get(sim.id)!, sim);
    }
    this.rebalanceBots();
    client.view = new StateView();
    this.seen.set(client.sessionId, newSeen());
    this.world.updateVision(); // the new hero is a vision source of its team right away
    this.syncViews(); // before the first full state is sent
  }

  /**
   * Connection lost without a leave (GAME_DESIGN §7): the hero stays in the match for
   * RECONNECT_HOLD_MS, played by a bot meanwhile; the client may come back with its reconnection
   * token (same session → same hero, team, gold, items). When the hold expires Colyseus calls onLeave.
   */
  override onDrop(client: Client): void {
    const id = heroIdOf(client.sessionId);
    const hs = this.state.heroes.get(id);
    if (!hs || !this.world.heroes.has(id)) return; // nothing to hold: onLeave follows
    this.held.add(id);
    hs.connected = false;
    this.world.addBot(id);
    // rejected when the hold expires (then Colyseus calls onLeave) or when the room is disposing
    Promise.resolve(this.allowReconnection(client, MatchRoom.reconnectHoldMs / 1000)).catch(() => {});
  }

  override onReconnect(client: Client): void {
    const id = heroIdOf(client.sessionId);
    this.held.delete(id);
    this.world.releaseBot(id);
    const hs = this.state.heroes.get(id);
    if (hs) hs.connected = true;
    if (!this.seen.has(client.sessionId)) this.seen.set(client.sessionId, newSeen());
    if (!client.view) client.view = new StateView();
    this.syncViews();
  }

  /** Left for good (leave(), or the reconnection hold expired): a bot takes the hero over (keeps teams full). */
  override onLeave(client: Client): void {
    const id = heroIdOf(client.sessionId);
    this.seen.delete(client.sessionId);
    this.held.delete(id);
    if (this.state.hostId === client.sessionId) {
      // the host passes to the next player still in the room
      this.state.hostId = this.clients.find((c) => c.sessionId !== client.sessionId)?.sessionId ?? '';
    }
    if (this.state.phase === 'lobby') {
      // nothing to keep before the start: the seat simply frees up
      this.removeHeroEverywhere(id);
      this.afterLobbyChange();
      return;
    }
    if (this.world.heroes.has(id)) this.botTakeOver(id);
    this.rebalanceBots();
  }

  // ── practice room ──

  private onPractice(raw: unknown): void {
    if (!this.practice || this.state.phase !== 'playing') return;
    const msg = raw as PracticeMsg | null;
    if (msg?.type === 'enemyHero') {
      const enemy = typeof msg.heroId === 'string' ? this.practice.changeEnemy(msg.heroId, (id) => this.removeHeroEverywhere(id)) : null;
      if (enemy) this.addHeroState(enemy, '', true);
    } else {
      this.practice.handle(raw);
    }
    this.state.practiceFight = this.practice.fight;
    this.state.practiceMinions = this.practice.minions;
  }

  // ── custom room lobby ──

  private isHostInLobby(client: Client): boolean {
    return this.state.phase === 'lobby' && this.state.hostId === client.sessionId;
  }

  private hasBotOn(team: Team): boolean {
    for (const id of this.world.bots.keys()) {
      if (!this.held.has(id) && this.world.heroes.get(id)?.team === team) return true;
    }
    return false;
  }

  /**
   * Lobby: moves a player's hero to `team`. A team full of players, or with a player on the same
   * hero, refuses; a full team with a bot swaps that bot to the player's old team. A bot playing the
   * same hero gets another one.
   */
  private moveToTeam(id: string, team: Team): void {
    const sim = this.world.heroes.get(id);
    const hs = this.state.heroes.get(id);
    if (!sim || !hs || sim.team === team) return;
    const from = sim.team;
    const heroId = sim.def?.id ?? '';
    if (this.playerHas(team, heroId)) return;
    const twin = this.botWith(team, heroId);
    const full = this.teamCounts()[team] >= TEAM_SIZE;
    if (full && !this.hasBotOn(team)) return;
    if (twin) this.removeHeroEverywhere(twin);
    else if (full) this.removeBot(team);
    this.world.removeHero(id);
    const moved = this.world.addHero({ id, team, heroId, name: sim.name, heroClass: sim.heroClass });
    hs.team = team;
    this.syncHero(hs, moved);
    if (full) this.addBotHero(from);
    else if (twin) this.addBotHero(team);
    this.afterLobbyChange();
  }

  /** The world does not step in the lobby: refresh vision and the per-client views by hand. */
  private afterLobbyChange(): void {
    this.world.updateVision();
    this.syncViews();
  }

  /** A server bot plays this (former player) hero from now on: level, gold, items are kept. */
  private botTakeOver(id: string): void {
    this.world.addBot(id);
    const hs = this.state.heroes.get(id);
    if (hs) {
      hs.isBot = true;
      hs.sessionId = '';
      hs.connected = true;
    }
    // the bot replaces a player: it is wanted even in a room that asked for no bots
    if (this.botTarget !== 'fill') this.botTarget = Math.min(MAX_PLAYERS, this.botTarget + 1);
  }

  /** Bots that count as bots (a held hero belongs to a player who may come back). */
  private botCount(): number {
    let n = 0;
    for (const id of this.world.bots.keys()) if (!this.held.has(id)) n++;
    return n;
  }

  // ── bots (T6.1) ──

  private applyBotOptions(o: JoinOptions | undefined): void {
    if (!o || this.practice) return;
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
    if (this.practice) return; // its only other hero is the practice enemy
    if (this.botTarget === 0 && this.botCount() === 0) return;
    const humans = this.world.heroes.size - this.botCount();
    const free = Math.max(0, MAX_PLAYERS - humans);
    const want = this.botTarget === 'fill' ? free : Math.min(this.botTarget, free);
    while (this.botCount() > want) {
      const c = this.teamCounts();
      if (!this.removeBot(c.blue > c.red ? 'blue' : c.red > c.blue ? 'red' : undefined)) break;
    }
    while (this.botCount() < want) {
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
      if (this.held.has(id)) continue;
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

  /** Does a player (connected or held for reconnection) of `team` play `heroId`? */
  private playerHas(team: Team, heroId: string): boolean {
    if (!heroId) return false;
    for (const h of this.world.heroes.values()) {
      if (h.team === team && h.def?.id === heroId && (!this.world.bots.has(h.id) || this.held.has(h.id))) return true;
    }
    return false;
  }

  /** Id of the bot of `team` playing `heroId`, if any. */
  private botWith(team: Team, heroId: string): string | undefined {
    if (!heroId) return undefined;
    for (const id of this.world.bots.keys()) {
      const h = this.world.heroes.get(id);
      if (h && !this.held.has(id) && h.team === team && h.def?.id === heroId) return id;
    }
    return undefined;
  }

  /** A hero nobody in `team` plays, of the same class as `heroId` when there is one. */
  private freeHeroLike(team: Team, heroId: string): string {
    const used = new Set<string>();
    for (const h of this.world.heroes.values()) if (h.team === team && h.def) used.add(h.def.id);
    const free = Object.keys(HEROES).sort().filter((id) => !used.has(id));
    return free.find((id) => HEROES[id]!.heroClass === HEROES[heroId]?.heroClass) ?? free[0] ?? heroId;
  }

  private removeHeroEverywhere(id: string): void {
    this.world.removeHero(id);
    this.state.heroes.delete(id);
    for (const seen of this.seen.values()) seen.heroes.delete(id);
    this.held.delete(id);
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
    if (this.state.phase === 'lobby') return; // nothing moves until the host starts
    const t0 = performance.now();
    // once the ended state has been synced there is nothing left to do (step() is a no-op too)
    const wasEnded = this.world.phase === 'ended' && this.state.phase === 'ended';
    this.world.step();
    this.practice?.afterStep();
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
    const tv = performance.now();
    this.syncViews();
    this.lastSyncViewsMs = performance.now() - tv;
    // Patch first, then the tick's events: a client never gets e.g. a death event before the state
    // that shows it (the regular patch interval keeps running; extra patches without changes send nothing).
    this.broadcastPatch();
    this.sendEvents(this.world.drainEvents());
    this.lastUpdateMs = performance.now() - t0;
  }

  /**
   * Sends the tick's events. `onlyTo` events go to their hero's client; the others only to the
   * clients whose team may see them (eventVisibleTo), so events never reveal a unit hidden by fog,
   * bush or stealth.
   */
  private sendEvents(events: SimEvent[]): void {
    for (const e of events) {
      if (e.onlyTo) {
        const sid = e.onlyTo.startsWith('hero_') ? e.onlyTo.slice(5) : e.onlyTo;
        this.clients.getById(sid)?.send(e.type, e.data);
        continue;
      }
      const blue = this.eventVisibleTo('blue', e);
      const red = this.eventVisibleTo('red', e);
      if (blue && red) {
        this.broadcast(e.type, e.data);
        continue;
      }
      if (!blue && !red) continue;
      for (const client of this.clients) {
        const team = this.teamOf(client.sessionId);
        if ((team === 'blue' && blue) || (team === 'red' && red)) client.send(e.type, e.data);
      }
    }
  }

  /**
   * Event filter (fog of war). Positionless match events (hero / structure deaths for the kill feed,
   * respawn at the fountain, level up, announce, game over) go to everyone. Damage / heal: the team
   * must see the target. Death of a minion / monster / summon / herald: seen now or last tick.
   * castFx: the team sees the caster, or (caster not stealthed) the effect origin `from`.
   */
  eventVisibleTo(team: Team, e: SimEvent): boolean {
    const v = this.world.vision;
    switch (e.type) {
      case 'damage':
      case 'heal': {
        const d = e.data as ServerEvents['damage'] | ServerEvents['heal'];
        return v.canSeeId(team, d.targetId, this.world, { x: d.x, y: d.y });
      }
      case 'death': {
        const d = e.data as ServerEvents['death'];
        if (d.unitKind === 'hero' || d.unitKind === 'tower' || d.unitKind === 'nexus') return true;
        return v.canSeeId(team, d.unitId, this.world);
      }
      case 'castFx': {
        const d = e.data as ServerEvents['castFx'];
        const caster = this.world.getUnit(d.casterId);
        if (caster && v.canSeeUnit(team, caster)) return true;
        if (caster && hasStatus(caster, 'stealth')) return false;
        return v.canSeePoint(team, d.from.x, d.from.y);
      }
      default:
        return true;
    }
  }

  private teamOf(sessionId: string): Team | undefined {
    return this.world.heroes.get(heroIdOf(sessionId))?.team;
  }

  /**
   * Fog of war per client (StateView), from world.vision (sim/systems/vision.ts):
   *  - heroes: always listed (scoreboard); the HERO_POS_TAG fields (position, hp, shield, cast /
   *    recall...) only while the client's team sees the hero;
   *  - units (minions, monsters, herald, summons): only while seen; structures always;
   *  - projectiles: own team's always, others while their point is in vision;
   *  - zones: own team's always, enemy ones while in vision, `hiddenFromEnemies` never.
   * A client without a hero sees only what is always visible.
   */
  private syncViews(): void {
    const v = this.world.vision;
    for (const client of this.clients) {
      const view = client.view;
      const seen = this.seen.get(client.sessionId);
      if (!view || !seen) continue;
      const team = this.teamOf(client.sessionId);
      for (const sim of this.world.heroes.values()) {
        const hs = this.state.heroes.get(sim.id);
        if (!hs) continue;
        const visible = team !== undefined && v.canSeeUnit(team, sim);
        if (visible === seen.heroes.has(sim.id)) continue;
        if (visible) {
          view.add(hs, HERO_POS_TAG);
          seen.heroes.add(sim.id);
        } else {
          view.remove(hs, HERO_POS_TAG);
          seen.heroes.delete(sim.id);
        }
      }
      for (const [id, us] of this.state.units) {
        const u = this.world.getUnit(id);
        const visible = !!u && (u.kind === 'tower' || u.kind === 'nexus' || (team !== undefined && v.canSeeUnit(team, u)));
        toggle(view, seen.units, id, us, visible);
      }
      for (const id of seen.units) if (!this.state.units.has(id)) seen.units.delete(id);
      for (const [id, ps] of this.state.projectiles) {
        const p = this.world.projectiles.get(id) ?? this.world.skillShots.get(id);
        const visible = team !== undefined && !!p && (p.team === team || v.canSeePoint(team, p.x, p.y));
        toggle(view, seen.projectiles, id, ps, visible);
      }
      for (const id of seen.projectiles) if (!this.state.projectiles.has(id)) seen.projectiles.delete(id);
      for (const [id, zs] of this.state.zones) {
        const z = this.world.zones.get(id);
        const visible =
          team !== undefined && !!z && (z.team === team || (!z.action.hiddenFromEnemies && v.canSeePoint(team, z.x, z.y, zoneExtent(z))));
        toggle(view, seen.zones, id, zs, visible);
      }
      for (const id of seen.zones) if (!this.state.zones.has(id)) seen.zones.delete(id);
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
    hero.cs = sim.cs;
    hero.recallStartAt = sim.recall ? sim.recall.startedAt : 0;
    hero.recallEndsAt = sim.recall ? sim.recall.endsAt : 0;
    for (let i = 0; i < sim.items.length; i++) {
      const id = sim.items[i] ?? '';
      if (i >= hero.items.length) hero.items.push(id);
      else if (hero.items[i] !== id) hero.items[i] = id;
    }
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

  /**
   * Team of a joining player: teams with a free seat (else a bot to replace); the asked one when it is
   * among them; else one where no player has the same hero, with the fewest heroes, then players.
   */
  private pickTeam(preferred: Team | undefined, heroId: string): Team {
    const counts = this.teamCounts();
    const both: Team[] = ['blue', 'red'];
    let open = both.filter((t) => counts[t] < TEAM_SIZE);
    if (!open.length) open = both.filter((t) => this.hasBotOn(t));
    if (preferred && open.includes(preferred)) return preferred;
    const players: Record<Team, number> = { blue: 0, red: 0 };
    for (const h of this.world.heroes.values()) if (!this.world.bots.has(h.id) || this.held.has(h.id)) players[h.team]++;
    const cost = (t: Team) => (this.playerHas(t, heroId) ? 1000 : 0) + counts[t] * 20 + players[t];
    return (open.length ? open : both).reduce((a, b) => (cost(b) < cost(a) ? b : a));
  }
}

/** First enemy of a practice room: Gorrum (a tank, takes a few hits), Aldric when the player is Gorrum. */
function defaultEnemy(playerHeroId: string): string {
  const id = playerHeroId === 'gorrum' ? 'aldric' : 'gorrum';
  return HEROES[id] ? id : defaultHeroId(0);
}

/** Hero given to a player who picked none: rotates through HEROES (sorted ids). */
export function defaultHeroId(joinIndex: number): string {
  const ids = Object.keys(HEROES).sort();
  return ids.length ? ids[joinIndex % ids.length]! : '';
}

export function heroIdOf(sessionId: string): string {
  return `hero_${sessionId}`;
}

/** Adds / removes one gated collection item to / from a client view when its visibility changed. */
function toggle(view: StateView, seen: Set<string>, id: string, item: UnitState | ProjectileState | ZoneState, visible: boolean): void {
  if (visible === seen.has(id)) return;
  if (visible) {
    view.add(item);
    seen.add(id);
  } else {
    view.remove(item);
    seen.delete(id);
  }
}

/** How far a zone reaches from its center (vision test: any part may be in sight). */
function zoneExtent(z: SimZone): number {
  const shape = z.action.shape;
  return shape.type === 'circle' ? shape.radius : Math.hypot(shape.length, shape.width); // rect: origin may be an end
}

function syncZone(zs: ZoneState, z: SimZone): void {
  zs.x = z.x;
  zs.y = z.y;
  zs.angle = z.angle;
  zs.armed = z.armed;
}

/** Room code alphabet: no 0/O, 1/I/L, so a code read aloud or typed is unambiguous. */
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Short custom-room code (5 chars, ~28 million combinations). Not game logic: Math.random is fine. */
export function roomCode(): string {
  let out = '';
  for (let i = 0; i < 5; i++) out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return out;
}

function teamOf(msg: { team?: unknown } | undefined): Team | undefined {
  const t = msg?.team;
  return t === 'blue' || t === 'red' ? t : undefined;
}
