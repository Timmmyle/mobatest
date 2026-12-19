/*
 * Contract between client/src/net (moba-engine, T1.2) and the scenes (moba-client).
 * Scenes only use GameNet; they never touch Colyseus directly.
 * moba-client can build against this with a fake implementation before T1.2 lands.
 */
import type {
  AttackMsg,
  CastMsg,
  JoinOptions,
  ServerEvents,
  SkillSlot,
  StatusType,
  Team,
  UnitKind,
  Vec2,
} from '@rift/shared';

/** Status icon on a unit. */
export interface StatusView {
  type: StatusType;
  /** Match time ms. */
  endsAt: number;
}

/** Render-ready unit (already interpolated / predicted). Plain object, safe to keep for one frame. */
export interface EntityView {
  id: string;
  kind: UnitKind;
  /** Hero id, minion type ('melee'|'ranged'), monster id, tower tier... */
  defId: string;
  team: Team | 'neutral';
  x: number;
  y: number;
  /** Radians. */
  facing: number;
  hp: number;
  maxHp: number;
  shield: number;
  dead: boolean;
  statuses: readonly StatusView[];
  /** Collision radius in world px (T1.2; optional so fakes need not set it). */
  radius?: number;
  /** Match time ms when the latest basic-attack windup started (T2.1, attack animation). 0/undefined = never. */
  attackingAt?: number;
  /** Takes no damage right now (M4): protected tower / nexus, monster walking home. Draw a shield / grey bar. */
  invulnerable?: boolean;
  /** Current target of a tower / monster ('' = none) (M4): tower aim line. Heroes use attackTargetId. */
  targetId?: string;
  /** Timed jungle buffs (M4): id 'red' | 'blue' and match ms when it ends. */
  buffs?: readonly BuffView[];
}

/** Timed jungle buff on a unit (M4). */
export interface BuffView {
  /** CampReward buffId: 'red' | 'blue'. */
  id: string;
  /** Match time ms. */
  endsAt: number;
}

/** Render-ready hero. */
export interface HeroView extends EntityView {
  kind: 'hero';
  sessionId: string;
  name: string;
  level: number;
  xp: number;
  gold: number;
  skillPoints: number;
  /** Index 0 = slot 1. */
  skillRanks: readonly number[];
  /** Match time ms when slot i+1 is ready. */
  cooldownEnds: readonly number[];
  items: readonly string[];
  kills: number;
  deaths: number;
  assists: number;
  respawnAt: number;
  connected: boolean;
  /** True for the hero controlled by this client. */
  isLocal: boolean;
  /** Current move speed px/s (T1.2). */
  moveSpeed?: number;
  /** Locked basic-attack target id ('' = none) (T2.1). */
  attackTargetId?: string;
  /** HeroDef id ('' / undefined = dev hero without HeroDef) (T3.1). */
  heroId?: string;
  /** Match time ms when the current cast time ends; 0/undefined = not casting (T3.1). */
  castingUntil?: number;
  /** Slot being cast (0 = none) (T3.1). */
  castingSlot?: number;
  /** Match time ms when the current channel ends; 0/undefined = not channeling (T3.1). */
  channelUntil?: number;
  /** XP still needed for the next level (0 at max level) (M4, from XP_TABLE). */
  xpToNext?: number;
  /** Total XP at the start of the current level / of the next level (XP bar = (xp − start) / (end − start)) (M4). */
  xpLevelStart?: number;
  xpLevelEnd?: number;
  /** Server-side bot (T6.1): the client may tag its name. */
  isBot?: boolean;
  /**
   * In stealth (status 'stealth', e.g. Kage skill 2). Enemies in stealth are never in the Snapshot
   * (the server withholds their position), so a stealthed hero here is yourself or an ally:
   * draw it translucent.
   */
  stealthed?: boolean;
}

/** Persistent skill zone to draw. */
export interface ZoneView {
  id: string;
  ownerId: string;
  team: Team;
  skillId: string;
  shape: 'circle' | 'rect';
  x: number;
  y: number;
  radius: number;
  length: number;
  width: number;
  angle: number;
  endsAt: number;
  /** ZoneAction.fx visual hint (T3.1). */
  fx?: string;
  /** Hidden from enemies (trap): do not draw when zone.team !== your team (T3.1, server filtering in M5). */
  hidden?: boolean;
  /** Trap not triggered yet (T3.1). */
  armed?: boolean;
}

/** Basic-attack projectile in flight (T2.1), interpolated like units. */
export interface ProjectileView {
  id: string;
  ownerId: string;
  team: Team | 'neutral';
  x: number;
  y: number;
  angle: number;
  radius: number;
  /** Basic attack: 'basic_<class>'; skill projectile: the skill id. */
  fx: string;
  /** Skill id for skill projectiles, '' / undefined for basic attacks (T3.1). */
  skillId?: string;
}

/** Everything a frame needs. Only contains what this client is allowed to see (fog filtered server-side). */
export interface Snapshot {
  /** Estimated current match time ms (server time + elapsed). Use it for cooldown/respawn countdowns. */
  timeMs: number;
  phase: 'waiting' | 'heroSelect' | 'playing' | 'ended';
  winner: Team | '';
  local: HeroView | null;
  /** Heroes this client can see. Enemies whose position the server withholds (stealth; fog in M5) are absent. */
  heroes: readonly HeroView[];
  units: readonly EntityView[];
  zones: readonly ZoneView[];
  /** MapDef.id in play (T1.2), e.g. RIFT_MAP.id. Empty until the first state arrives. */
  mapId?: string;
  /** Projectiles in flight (T2.1), interpolated INTERPOLATION_DELAY_MS in the past like units. */
  projectiles?: readonly ProjectileView[];
}

/** Connected match session. Created by `joinMatch()` (T1.2). */
export interface GameNet {
  readonly roomId: string;
  readonly sessionId: string;
  readonly team: Team | null;
  /** Round-trip time ms (smoothed). */
  readonly pingMs: number;

  /**
   * Call once per render frame. Advances interpolation (others ~100ms in the past)
   * and local prediction, then returns the view to draw.
   */
  snapshot(): Snapshot;

  /** Current WASD (normalized or zero) and cursor in world px. net/ sends it at 20 Hz with seq and predicts locally. */
  setInput(move: Vec2, aim: Vec2): void;

  attack(msg: AttackMsg): void;
  stopAttack(): void;
  cast(msg: CastMsg): void;
  levelSkill(slot: SkillSlot): void;
  recall(): void;
  buy(itemId: string): void;
  sell(slot: number): void;
  selectHero(heroId: string): void;

  /** Subscribe to a server event. Returns an unsubscribe function. */
  on<K extends keyof ServerEvents>(type: K, cb: (event: ServerEvents[K]) => void): () => void;
  /** Connection lost / reconnecting / reconnected. */
  onConnectionChange(cb: (state: 'connected' | 'reconnecting' | 'closed') => void): () => void;

  leave(): Promise<void>;

  /** Dev commands (T3.1). Present in dev builds; the server ignores them when NODE_ENV=production. */
  dev?: DevCommands;
}

/** Dev / testing helpers (T3.1). */
export interface DevCommands {
  /** Teleport the own hero (world px, nearest free spot). */
  teleport(x: number, y: number): void;
  /** Set the own hero level 1..10 (e.g. 4 to learn the ult). */
  setLevel(level: number): void;
  /** All own skills ready. */
  resetCooldowns(): void;
}

/** Factory implemented by net/ in T1.2: `joinMatch(options)` → GameNet. */
export type JoinMatch = (options?: JoinOptions) => Promise<GameNet>;
