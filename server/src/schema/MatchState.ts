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

/**
 * View tag of hero position fields (x, y, facing). Each client's StateView holds this tag on a hero
 * only while the client may see that hero: an enemy in stealth (and, from M5, in the fog) is
 * removed, so its position is never sent to the other team. Non-hero units are not tagged yet.
 */
export const HERO_POS_TAG = 1;

/** Fields of every unit. `posTag` tags x / y / facing with a view tag (heroes). */
function unitFields(posTag?: number) {
  const pos = <B extends { view(tag?: number): B }>(b: B): B => (posTag === undefined ? b : b.view(posTag));
  return {
    id: t.string().default(''),
    kind: t.string().default(''), // UnitKind
    defId: t.string().default(''), // hero id / minion type / monster id / tower tier
    team: t.string().default(''), // Team | 'neutral'
    /** Position / facing: tagged for heroes (HERO_POS_TAG), see unitFields(). */
    x: pos(t.number().default(0)),
    y: pos(t.number().default(0)),
    /** Facing angle in radians. */
    facing: pos(t.number().default(0)),
    hp: t.number().default(0),
    maxHp: t.number().default(0),
    shield: t.number().default(0),
    dead: t.boolean().default(false),
    statuses: t.array(StatusState),
    /** Collision radius in world px (T1.1). */
    radius: t.number().default(0),
    /** Match time (ms) of the latest basic-attack windup start (T2.1, attack animation); 0 = never. */
    attackingAt: t.number().default(0),
    /** Takes no damage right now: protected structure, monster walking home (M4). */
    invulnerable: t.boolean().default(false),
    /** Current attack target of a tower / monster ('' = none) (M4). Heroes use attackTargetId. */
    targetId: t.string().default(''),
    /** Timed jungle buffs (M4): type = buff id ('red' | 'blue'), endsAt = match ms. */
    buffs: t.array(StatusState),
  };
}

/** Every unit that is not a hero: minion, monster, tower, nexus, summon, herald. */
export const UnitState = schema(unitFields(), 'UnitState');
export type UnitState = SchemaType<typeof UnitState>;

/**
 * Hero = unit fields (position tagged HERO_POS_TAG) + player data.
 * Not UnitState.extend(): inherited fields cannot be re-tagged. Same field names/order on the wire.
 */
export const HeroState = schema(
  {
    ...unitFields(HERO_POS_TAG),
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
    /** HeroDef id ('' for dev heroes without HeroDef) (T3.1). */
    heroId: t.string().default(''),
    /** Match time when the current cast time ends (0 = not casting) (T3.1). */
    castingUntil: t.number().default(0),
    /** Slot being cast (0 = none) (T3.1). */
    castingSlot: t.uint8().default(0),
    /** Match time when the current channel ends (0 = not channeling) (T3.1). */
    channelUntil: t.number().default(0),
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
    /** Visual hint (ZoneAction.fx) (T3.1). */
    fx: t.string().default(''),
    /** ZoneAction.hiddenFromEnemies: enemy clients must not draw it (server-side filtering comes with fog, M5) (T3.1). */
    hidden: t.boolean().default(false),
    /** Trap still waiting for its trigger (T3.1). */
    armed: t.boolean().default(false),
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
    /** Skill id for skill projectiles ('' = basic attack) (T3.1). fx is the skill id too. */
    skillId: t.string().default(''),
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
