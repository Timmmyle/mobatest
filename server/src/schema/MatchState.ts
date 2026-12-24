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
 * View tag of the "only while seen" hero fields: position (x, y, facing), hp, shield and the
 * activity fields (attack target, cast / channel, recall). Each client's StateView holds this tag
 * on a hero only while the client may see that hero (own team; enemies outside fog / bushes /
 * stealth, see sim/systems/vision.ts): those fields of a hidden enemy are never sent. The rest
 * (name, level, K/D/A, cs, items, dead, respawnAt...) stays visible for the scoreboard.
 * Non-hero units, zones and projectiles are gated per item instead (collections marked .view()).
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
    hp: pos(t.number().default(0)),
    maxHp: t.number().default(0),
    shield: pos(t.number().default(0)),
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
    attackTargetId: t.string().default('').view(HERO_POS_TAG),
    /** HeroDef id ('' for dev heroes without HeroDef) (T3.1). */
    heroId: t.string().default(''),
    /** Match time when the current cast time ends (0 = not casting) (T3.1). */
    castingUntil: t.number().default(0).view(HERO_POS_TAG),
    /** Slot being cast (0 = none) (T3.1). */
    castingSlot: t.uint8().default(0).view(HERO_POS_TAG),
    /** Match time when the current channel ends (0 = not channeling) (T3.1). */
    channelUntil: t.number().default(0).view(HERO_POS_TAG),
    /** Creep score: minions + jungle monsters last-hit (M5, scoreboard). */
    cs: t.uint16().default(0),
    /** Recall (B) channel start / end, match ms; both 0 = not recalling (M5). */
    recallStartAt: t.number().default(0).view(HERO_POS_TAG),
    recallEndsAt: t.number().default(0).view(HERO_POS_TAG),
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
    /** ZoneAction.hiddenFromEnemies (T3.1). Since M5 such zones are never sent to enemy clients (zones are gated per item). */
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
    /** 'waiting' | 'lobby' (custom room, before the host starts) | 'heroSelect' | 'playing' | 'ended' */
    phase: t.string().default('waiting'),
    /** Match time in ms (advances TICK_MS per tick while playing). */
    timeMs: t.number().default(0),
    tick: t.uint32().default(0),
    winner: t.string().default(''), // '' | Team
    /** Keyed by hero entity id. */
    heroes: t.map(HeroState),
    /**
     * Keyed by unit id. Gated per item (fog of war, M5): a client receives a unit only while its
     * StateView holds it (MatchRoom.syncViews: own team, structures, enemies / monsters in vision).
     */
    units: t.map(UnitState).view(),
    /** Gated per item like units: enemy zones only in vision, hiddenFromEnemies zones never. */
    zones: t.map(ZoneState).view(),
    /** Custom room: sessionId of the host (may add bots and start); '' in other rooms. */
    hostId: t.string().default(''),
    /** MapDef.id of the map in play (T1.1); the client resolves it for prediction. */
    mapId: t.string().default(''),
    /** Projectiles in flight keyed by id (T2.1). */
    projectiles: t.map(ProjectileState).view(),
    /** Practice room, and its switches: the enemy fights back, minion waves are on. */
    practice: t.boolean().default(false),
    practiceFight: t.boolean().default(false),
    practiceMinions: t.boolean().default(false),
  },
  'MatchState',
);
export type MatchState = SchemaType<typeof MatchState>;
