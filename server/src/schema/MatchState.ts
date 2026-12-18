/*
 * Colyseus state skeleton (synced to clients). Uses the schema() builder (no decorators).
 * T1.1+ (moba-engine) extends these: add fields at the END of a schema to keep things readable.
 * All primitives have explicit defaults (schema fields are undefined otherwise).
 * Rule: state holds what clients must render; transient sim data lives in server/src/sim.
 */
import { schema, t, type SchemaType } from '@colyseus/schema';

/** A status shown on a unit (icon above head). */
export const StatusState = schema(
  {
    type: t.string().default(''), // StatusType
    endsAt: t.number().default(0), // match time ms
  },
  'StatusState',
);
export type StatusState = SchemaType<typeof StatusState>;

/** Every unit that is not a hero: minion, monster, tower, nexus, summon, herald. */
export const UnitState = schema(
  {
    id: t.string().default(''),
    kind: t.string().default(''), // UnitKind
    defId: t.string().default(''), // hero id / minion type / monster id / tower tier
    team: t.string().default(''), // Team | 'neutral'
    x: t.number().default(0),
    y: t.number().default(0),
    /** Facing angle in radians. */
    facing: t.number().default(0),
    hp: t.number().default(0),
    maxHp: t.number().default(0),
    shield: t.number().default(0),
    dead: t.boolean().default(false),
    statuses: t.array(StatusState),
    /** Collision radius in world px (T1.1). */
    radius: t.number().default(0),
    /** Match time (ms) of the latest basic-attack windup start (T2.1, attack animation); 0 = never. */
    attackingAt: t.number().default(0),
  },
  'UnitState',
);
export type UnitState = SchemaType<typeof UnitState>;

/** Hero = unit + player data. */
export const HeroState = UnitState.extend(
  {
    sessionId: t.string().default(''),
    name: t.string().default(''),
    level: t.uint8().default(1),
    xp: t.number().default(0),
    gold: t.number().default(0),
    skillPoints: t.uint8().default(0),
    /** Ranks of skills 1,2,3 (index 0 = slot 1). */
    skillRanks: t.array('uint8'),
    /** Match time (ms) when skill slot i+1 is ready. */
    cooldownEnds: t.array('number'),
    /** Item ids per slot ('' = empty). */
    items: t.array('string'),
    kills: t.uint16().default(0),
    deaths: t.uint16().default(0),
    assists: t.uint16().default(0),
    /** Match time when the hero respawns (valid while dead). */
    respawnAt: t.number().default(0),
    /** Last InputMsg.seq applied by the server (for client reconciliation). */
    lastInputSeq: t.uint32().default(0),
    connected: t.boolean().default(true),
    isBot: t.boolean().default(false),
    /** Current move speed px/s (T1.1, used by client prediction). */
    moveSpeed: t.number().default(0),
    /** Locked basic-attack target id ('' = none) (T2.1). */
    attackTargetId: t.string().default(''),
  },
  'HeroState',
);
export type HeroState = SchemaType<typeof HeroState>;

/** Persistent skill zone (wall, storm, trap) the client must draw. */
export const ZoneState = schema(
  {
    id: t.string().default(''),
    ownerId: t.string().default(''),
    team: t.string().default(''),
    skillId: t.string().default(''),
    shape: t.string().default(''), // 'circle' | 'rect'
    x: t.number().default(0),
    y: t.number().default(0),
    radius: t.number().default(0),
    length: t.number().default(0),
    width: t.number().default(0),
    angle: t.number().default(0),
    endsAt: t.number().default(0),
  },
  'ZoneState',
);
export type ZoneState = SchemaType<typeof ZoneState>;

/** Basic-attack projectile in flight (T2.1). Short-lived; interpolated by the client like units. */
export const ProjectileState = schema(
  {
    id: t.string().default(''),
    ownerId: t.string().default(''),
    team: t.string().default(''), // Team | 'neutral'
    x: t.number().default(0),
    y: t.number().default(0),
    angle: t.number().default(0),
    radius: t.number().default(0),
    fx: t.string().default(''),
  },
  'ProjectileState',
);
export type ProjectileState = SchemaType<typeof ProjectileState>;

/** Root state of a MatchRoom. */
export const MatchState = schema(
  {
    /** 'waiting' | 'heroSelect' | 'playing' | 'ended' */
    phase: t.string().default('waiting'),
    /** Match time in ms (advances TICK_MS per tick while playing). */
    timeMs: t.number().default(0),
    tick: t.uint32().default(0),
    winner: t.string().default(''), // '' | Team
    /** Keyed by hero entity id. */
    heroes: t.map(HeroState),
    /** Keyed by unit id. */
    units: t.map(UnitState),
    zones: t.map(ZoneState),
    /** MapDef.id of the map in play (T1.1); the client resolves it for prediction. */
    mapId: t.string().default(''),
    /** Projectiles in flight keyed by id (T2.1). */
    projectiles: t.map(ProjectileState),
  },
  'MatchState',
);
export type MatchState = SchemaType<typeof MatchState>;
