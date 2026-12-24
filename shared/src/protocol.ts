/*
 * Messages between client and server (Colyseus room messages).
 * State (positions, HP, cooldowns...) is synced by Colyseus schema, NOT by these messages.
 * Messages are only for player intent (C2S) and one-shot events for effects/UI (S2C).
 */
import type { DamageType, HeroClass, SkillSlot, Team, UnitKind, Vec2 } from './types/common';

// ── Client → Server ──────────────────────────────────────────────────────────

/** Message type names sent by the client. */
export const C2S = {
  input: 'input',
  attack: 'attack',
  stopAttack: 'stopAttack',
  cast: 'cast',
  levelSkill: 'levelSkill',
  recall: 'recall',
  buy: 'buy',
  sell: 'sell',
  selectHero: 'selectHero',
  /** Custom room lobby (phase 'lobby'): host adds / removes a bot on a team. */
  lobbyAddBot: 'lobbyAddBot',
  lobbyRemoveBot: 'lobbyRemoveBot',
  /** Custom room lobby: a player moves to the other team. */
  lobbySetTeam: 'lobbySetTeam',
  /** Custom room lobby: host starts the match. */
  lobbyStart: 'lobbyStart',
  /** Practice room (JoinOptions.practice): levels, enemy hero, waves... */
  practice: 'practice',
  /** Dev only (T3.1): ignored by servers running with NODE_ENV=production. */
  devTeleport: 'devTeleport',
  devSetLevel: 'devSetLevel',
  devResetCooldowns: 'devResetCooldowns',
} as const;

/**
 * Sent every client tick (20 Hz) and whenever keys change.
 * `seq` increases by 1 per message; the server acks the last applied seq in HeroState.lastInputSeq.
 */
export interface InputMsg {
  seq: number;
  /** WASD direction, normalized (length 0 or 1). */
  move: Vec2;
  /** Cursor position in world px. */
  aim: Vec2;
}

/**
 * Left click. `targetId` = clicked enemy (lock target, auto-approach).
 * `point` only = clicked ground → server attacks the enemy nearest `point` within BASIC_ATTACK_PICK_RADIUS.
 * Holding the button re-sends this every ~200ms.
 */
export interface AttackMsg {
  targetId?: string;
  point?: Vec2;
}

/** Release lock / stop auto-attacking. */
export type StopAttackMsg = Record<string, never>;

/** Cast a skill toward `point` (cursor, world px). `targetId` for unit-targeted skills if hovered. */
export interface CastMsg {
  slot: SkillSlot;
  point: Vec2;
  targetId?: string;
}

/** Ctrl+1/2/3. */
export interface LevelSkillMsg {
  slot: SkillSlot;
}

/** B. */
export type RecallMsg = Record<string, never>;

export interface BuyMsg {
  itemId: string;
}

/** Sell the item in inventory slot 0..ITEM_SLOTS−1. */
export interface SellMsg {
  slot: number;
}

/** Hero select phase. */
export interface SelectHeroMsg {
  heroId: string;
}

/** Lobby: add / remove one bot on `team` (host only). */
export interface LobbyBotMsg {
  team: Team;
}

/** Lobby: move the sender's hero to `team` (refused when that team is full of players). */
export interface LobbySetTeamMsg {
  team: Team;
}

/** Lobby: start the match (host only). `fillBots` = bots take every free seat first (full teams). */
export interface LobbyStartMsg {
  fillBots?: boolean;
}

/** Practice room controls (ignored in every other room). */
export type PracticeMsg =
  | { type: 'level'; who: 'me' | 'enemy'; level: number }
  | { type: 'enemyHero'; heroId: string }
  /** true = the enemy plays as a bot, false = it stands still. */
  | { type: 'fight'; on: boolean }
  | { type: 'minions'; on: boolean }
  /** Puts the enemy in front of the player. */
  | { type: 'bring' }
  /** Full HP and all skills ready for both heroes. */
  | { type: 'restore' };

/** Dev (T3.1): teleport the own hero to (x, y) world px (nearest free spot). */
export interface DevTeleportMsg {
  x: number;
  y: number;
}

/** Dev (T3.1): set the own hero level 1..10 (stats + skill points recomputed). */
export interface DevSetLevelMsg {
  level: number;
}

/** Dev (T3.1): all skills of the own hero ready. */
export type DevResetCooldownsMsg = Record<string, never>;

/** Map of client message type → payload. */
export interface ClientMessages {
  input: InputMsg;
  attack: AttackMsg;
  stopAttack: StopAttackMsg;
  cast: CastMsg;
  levelSkill: LevelSkillMsg;
  recall: RecallMsg;
  buy: BuyMsg;
  sell: SellMsg;
  selectHero: SelectHeroMsg;
  lobbyAddBot: LobbyBotMsg;
  lobbyRemoveBot: LobbyBotMsg;
  lobbySetTeam: LobbySetTeamMsg;
  lobbyStart: LobbyStartMsg;
  practice: PracticeMsg;
  devTeleport: DevTeleportMsg;
  devSetLevel: DevSetLevelMsg;
  devResetCooldowns: DevResetCooldownsMsg;
}

/** Options sent in joinOrCreate(ROOM_MATCH, options). */
export interface JoinOptions {
  name?: string;
  heroId?: string;
  /** Preferred team; server may override to balance. */
  team?: Team;
  /** Dev/testing (T2.1): class stats to use while heroId has no HeroDef (default 'fighter'). */
  devClass?: HeroClass;
  /**
   * Server-side hero bots (T6.1). `fillBots: true` keeps the teams full (bots take every free slot);
   * `bots: N` asks for N bots (capped by free slots). Applied when the room is created and when a client
   * joins with it (an existing room can be asked for more bots, never fewer). Real players joining a full
   * room replace a bot.
   */
  bots?: number;
  fillBots?: boolean;
  /**
   * Custom room ("Tạo phòng"): only read when the room is created. The room is private (never found by
   * joinOrCreate), gets a short code as roomId (friends join with joinById), and waits in phase 'lobby'
   * until its host (MatchState.hostId) starts it. Friends may still join after the start (they take a bot's seat).
   */
  lobby?: boolean;
  /**
   * Practice room ("Huấn luyện"): only read when the room is created. Private, one player against one
   * enemy hero; free items anywhere, levels chosen with C2S.practice.
   */
  practice?: boolean;
}

// ── Server → Client events ───────────────────────────────────────────────────

/** Event type names sent by the server. */
export const S2C = {
  damage: 'damage',
  heal: 'heal',
  death: 'death',
  respawn: 'respawn',
  levelUp: 'levelUp',
  gold: 'gold',
  castFx: 'castFx',
  castFailed: 'castFailed',
  announce: 'announce',
  gameOver: 'gameOver',
  /** Result of a buy / sell request (shop). Only sent to the buyer. */
  shop: 'shop',
} as const;

/** Damage number / hit flash. Sent to clients that can see the target. */
export interface DamageEvent {
  sourceId: string;
  targetId: string;
  /** Post-mitigation amount (including shield absorbed). */
  amount: number;
  /** Part absorbed by shields. */
  absorbed: number;
  damageType: DamageType;
  source: 'basic' | 'skill' | 'dot' | 'tower' | 'minion' | 'monster';
  x: number;
  y: number;
}

export interface HealEvent {
  targetId: string;
  amount: number;
  x: number;
  y: number;
}

export interface DeathEvent {
  unitId: string;
  unitKind: UnitKind;
  killerId?: string;
  /** Allied heroes who damaged the victim in the last 10s (excluding killer). */
  assistIds: string[];
  /** Heroes only: match time (ms) when the hero respawns. */
  respawnAt?: number;
  /** Hero killed by a hero: kills in a row of the killer within MULTI_KILL_WINDOW_MS (2 = double kill). */
  multiKill?: number;
  /** First hero of the match killed by a hero. */
  firstBlood?: boolean;
}

export interface RespawnEvent {
  unitId: string;
  x: number;
  y: number;
}

export interface LevelUpEvent {
  heroId: string;
  level: number;
}

/** Floating "+20" gold. Only sent to the owning client. */
export interface GoldEvent {
  heroId: string;
  amount: number;
  reason: 'minion' | 'hero' | 'tower' | 'monster' | 'passive' | 'sell';
}

/**
 * Visual of a skill block. One event per executed action that needs a visual.
 * The client draws a placeholder per `kind` (same names as SkillAction.kind) and `fx`.
 */
export interface CastFxEvent {
  casterId: string;
  skillId: string;
  slot: SkillSlot | 0; // 0 = basic attack / passive
  kind: string;
  fx?: string;
  from: Vec2;
  to?: Vec2;
  radius?: number;
  /** Cone angle (deg) or line width depending on kind. */
  angleDeg?: number;
  width?: number;
  /** Lifetime of the visual, ms. */
  durationMs?: number;
  /** Projectile speed px/s for client-side extrapolation. */
  speed?: number;
}

export type CastFailReason = 'cooldown' | 'notLearned' | 'silenced' | 'stunned' | 'rooted' | 'noTarget' | 'dead' | 'busy';

/** Only sent to the caster. */
export interface CastFailedEvent {
  slot: SkillSlot;
  reason: CastFailReason;
}

/** Big screen banner (first blood, boss spawned, tower destroyed...). */
export interface AnnounceEvent {
  kind: 'firstBlood' | 'kill' | 'towerDestroyed' | 'bossSpawned' | 'bossKilled' | 'buffTaken' | 'heraldSpawned';
  team?: Team;
  actorId?: string;
  targetId?: string;
}

/** Why a buy / sell was refused. */
export type ShopFailReason = 'unknownItem' | 'gold' | 'slots' | 'range' | 'duplicate' | 'emptySlot';

/**
 * Result of a `buy` / `sell` request. Only sent to the requesting client. `gold` = gold after the
 * request. On success the item is already in / out of HeroState.items when this arrives.
 */
export interface ShopEvent {
  heroId: string;
  action: 'buy' | 'sell';
  ok: boolean;
  itemId: string;
  /** Inventory slot bought into / sold from (−1 when refused before a slot was known). */
  slot: number;
  /** Gold after the request. */
  gold: number;
  reason?: ShopFailReason;
}

export interface GameOverEvent {
  winner: Team;
  durationMs: number;
}

/** Map of server event type → payload. */
export interface ServerEvents {
  damage: DamageEvent;
  heal: HealEvent;
  death: DeathEvent;
  respawn: RespawnEvent;
  levelUp: LevelUpEvent;
  gold: GoldEvent;
  castFx: CastFxEvent;
  castFailed: CastFailedEvent;
  announce: AnnounceEvent;
  gameOver: GameOverEvent;
  shop: ShopEvent;
}
