/*
 * Engine tuning values that are not (yet) part of the shared contract.
 * Move to shared/src/constants.ts (via architect) once GAME_DESIGN fixes them.
 */

/** Heroes without a HeroDef whose attack range is at least this are ranged (T2.1 rule). */
export const RANGED_ATTACK_MIN_RANGE = 300;
/** Homing basic-attack projectile speed px/s (default when HeroDef has none). */
export const BASIC_PROJECTILE_SPEED = 1200;
/** Collision radius of a basic-attack projectile (visual + hit test). */
export const BASIC_PROJECTILE_RADIUS = 8;
/** Windup = this fraction of the attack period when HeroDef gives none. */
export const WINDUP_FRACTION = 0.3;
/** HeroDef windup never exceeds this fraction of the (sped up) attack period. */
export const MAX_WINDUP_FRACTION = 0.6;
/** During windup the target may move this far beyond attack range before the attack is cancelled. */
export const ATTACK_LEASH = 100;
/** Damage within this window before a hero death counts as an assist. */
export const ASSIST_WINDOW_MS = 10_000;
/** TBD (GD silent): assisting heroes split this fraction of HERO_KILL_GOLD evenly (no assist XP). */
export const ASSIST_GOLD_SHARE = 0.5;
/** Soft hero separation: fraction of the overlap resolved per tick (split between both). */
export const SEPARATION_RATE = 0.25;
/** Soft hero separation: max push per hero per tick (px). */
export const SEPARATION_MAX_PUSH = 6;

// ── skills / statuses (T3.1) ──
/** Knockback speed px/s when the status gives no duration. */
export const KNOCKBACK_SPEED = 1000;
/** Pull speed px/s when the status gives no duration. */
export const PULL_SPEED = 1200;
/** Summons attack enemies within this distance of their owner (SummonDef 'attackNearest'). */
export const SUMMON_LEASH = 600;
/** Idle summons stay this close to their owner. */
export const SUMMON_FOLLOW_DISTANCE = 120;
/**
 * Extra skill points on top of skillPointsAtLevel(L). 0 since M4 (GAME_DESIGN §4: level 1 has 1 point,
 * +1 per level). Kept as a knob for tests / dev.
 */
export const BONUS_SKILL_POINTS = 0;

// ── attack lock (M3 fix: walking away must end the fight) ──
/** An attack command counts as "held" this long (client resends every 200ms while the button is down). */
export const ATTACK_HOLD_MS = 450;
/** A single click chases the target at most this long. */
export const ATTACK_CHASE_MAX_MS = 3000;

// ── structures (M4) ──
/** TBD (not in GAME_DESIGN): tower / nexus armor and magic resist. */
export const STRUCTURE_ARMOR = 25;
export const STRUCTURE_MR = 25;
/** Tower shots on lane minions deal this fraction of tower damage, so waves tank long enough to push. */
export const TOWER_MINION_DAMAGE_MULT = 0.6;
/** Lane minion hits (melee and ranged) on towers / nexus deal this many times their AD. */
export const MINION_STRUCTURE_DAMAGE_MULT = 2;
/** Collision / hit radius of a tower and of the nexus (client art: 40×40 tower, 144×144 nexus). */
export const TOWER_RADIUS = 24;
export const NEXUS_RADIUS = 64;
/** Tower shot (homing) speed px/s. */
export const TOWER_PROJECTILE_SPEED = 1400;
/** Radius of the tower shot (visual + hit test). */
export const TOWER_PROJECTILE_RADIUS = 12;

// ── jungle (M4) ──
/** Monsters walking home after a leash reset move this much faster than their move speed. */
export const MONSTER_RETURN_SPEED_MULT = 1.5;
/** Spread of monster spawn spots around the camp center when CampPlacement.spawns is missing (px). */
export const CAMP_SPREAD = 70;
/** Projectile speed for ranged monsters (px/s). */
export const MONSTER_PROJECTILE_SPEED = 1000;

// ── minions (M5) ──
/** Collision radius per minion type (art 16–24 px). */
export const MINION_RADIUS = { melee: 18, ranged: 16 } as const;
/** Basic-attack windup per minion type (ms; attack speed comes from MINION_STATS). */
export const MINION_WINDUP_MS = { melee: 250, ranged: 300 } as const;
/** Minions notice enemies within this distance (center → enemy edge). Vision is 800 (GD §5). */
export const MINION_AGGRO_RANGE = 700;
/** A minion keeps its current target up to this far before re-picking. */
export const MINION_LEASH_RANGE = 850;
/** An enemy hero hitting an allied hero within this distance of a minion draws its attacks. */
export const MINION_HELP_RADIUS = 700;
/** How long minions keep attacking a hero drawn by a call for help (renewed by new hits). */
export const MINION_HELP_MS = 2000;
/** Ranged minion homing shot speed (px/s). */
export const MINION_PROJECTILE_SPEED = 900;
/** ProjectileState.fx of a ranged minion shot. */
export const MINION_PROJECTILE_FX = 'minion_ranged';
/** Spacing between minions of a wave at spawn (px). */
export const MINION_SPAWN_SPACING = 44;
/** Waypoint counts as reached within this distance (px). */
export const WAYPOINT_REACH = 72;
/** Within this distance a waypoint also counts as passed once the next one is closer. */
export const WAYPOINT_PASS = 200;
/** Soft separation between minions: fraction of the overlap per tick and max push (px). */
export const MINION_SEPARATION_RATE = 0.3;
export const MINION_SEPARATION_MAX_PUSH = 4;
/** Stuck detection: if a walking unit moved less than this in STUCK_CHECK_MS it side-steps for SIDESTEP_MS. */
export const STUCK_MIN_MOVE = 12;
export const STUCK_CHECK_MS = 500;
export const SIDESTEP_MS = 600;

// ── hero bots (M6 part, server-side AI) ──
/** Retreat to the fountain below this HP fraction; go back to lane at BOT_RESUME_HP. */
export const BOT_RETREAT_HP = 0.3;
export const BOT_RESUME_HP = 0.9;
/** Bots look for targets within their attack range + this. */
export const BOT_ENGAGE_EXTRA = 350;
/** Distance kept behind the allied minion front (melee / ranged heroes). */
export const BOT_FOLLOW_GAP_MELEE = 120;
export const BOT_FOLLOW_GAP_RANGED = 230;
/** Extra safety margin outside enemy tower range (px). */
export const BOT_TOWER_MARGIN = 80;
/** A tower counts as busy (safe to enter its range) while allied minions in range have HP for this many of its shots. */
export const BOT_TOWER_TANK_SHOTS = 3;
/** Bots re-send `attack` like a held mouse button (ms). */
export const BOT_ATTACK_RESEND_MS = 200;
/** Min / max time between two cast attempts (reaction time, ms). */
export const BOT_CAST_DELAY_MS = { min: 350, max: 900 } as const;
/** Minimum enemy minions around a minion before a bot spends a (non-ult) skill on the wave. */
export const BOT_WAVE_CLEAR_MIN = 3;
/** A retreating bot recalls (B) only with no visible enemy hero this close (edge distance, px)... */
export const BOT_RECALL_SAFE_RADIUS = 1000;
/** ...and when it was not damaged for this long (ms). */
export const BOT_RECALL_QUIET_MS = 1500;
/** Time between two shopping decisions (ms). */
export const BOT_SHOP_INTERVAL_MS = 500;
/** With full slots a bot replaces its cheapest non-boots item by one costing at least this many times more. */
export const BOT_UPGRADE_RATIO = 1.5;
/** Channel with live aim (Rex 3, Lumen 3): the bot aims at the nearest enemy hero within this edge distance (px). */
export const BOT_CHANNEL_AIM_RANGE = 2000;
/** Bots start a channelled skill only on heroes this close, whatever its range: farther ones walk out of the way. */
export const BOT_CHANNEL_CAST_RANGE = 1600;
/** Jungle farming (bots): a camp is taken only if the estimated damage taken leaves at least this HP fraction. */
export const BOT_CAMP_HP_RESERVE = 0.3;
/** After a leash reset (or giving up) a bot ignores that camp for this long (ms). */
export const BOT_CAMP_AVOID_MS = 10_000;
/** Laners take an own-side camp only within this distance (px), with HP ≥ BOT_LANER_CAMP_HP and no allied wave to follow. */
export const BOT_LANER_CAMP_RANGE = 1300;
export const BOT_LANER_CAMP_HP = 0.65;
/** A camp is skipped while an enemy hero is this close to it (px)... */
export const BOT_CAMP_CONTEST_RADIUS = 1000;
/** ...or when its centre is within enemy tower range + this margin (px). */
export const BOT_CAMP_TOWER_MARGIN = 350;
/** Jungler: invades enemy-side camps from this level; takes the boss from BOT_BOSS_LEVEL with ≥ BOT_BOSS_ALLIES allies near it. */
export const BOT_INVADE_LEVEL = 7;
export const BOT_BOSS_LEVEL = 9;
export const BOT_BOSS_ALLIES = 2;
export const BOT_BOSS_ALLY_RADIUS = 1600;
/** Jungler: waits at a camp that respawns within this time (ms); longer → helps the nearest lane meanwhile. */
export const BOT_JUNGLE_WAIT_MS = 15_000;
/** Jungler gank: chases an enemy hero below BOT_GANK_HP within BOT_GANK_RANGE (px) while its own HP ≥ 50%. */
export const BOT_GANK_RANGE = 1800;
export const BOT_GANK_HP = 0.45;
/** A bot that wants to move but stays within BOT_STUCK_LONG_DIST px for BOT_STUCK_LONG_MS counts as stuck (stats). */
export const BOT_STUCK_LONG_MS = 5000;
export const BOT_STUCK_LONG_DIST = 96;

// ── bot team planner (bots/team.ts) ──
/** Time between two team decisions (ms). */
export const BOT_TEAM_THINK_MS = 500;
/** A human plays the lane it is within this distance of (px)... */
export const BOT_HUMAN_LANE_DIST = 450;
/** ...once it stayed there this long (ms): first lane / change of lane / jungle. */
export const BOT_HUMAN_LANE_MS = 4000;
export const BOT_HUMAN_SWITCH_MS = 12_000;
export const BOT_HUMAN_JUNGLE_MS = 20_000;
/** Heroes within this of each other are in the same fight (px); a hit counts for BOT_FIGHT_HIT_MS (ms). */
export const BOT_FIGHT_RADIUS = 900;
export const BOT_FIGHT_HIT_MS = 3000;
/** Heroes (both teams) in a fight before a team sends help. */
export const BOT_FIGHT_MIN_HEROES = 3;
/** Helpers: at least this healthy, at most this far (px), up to this many more heroes than the enemy. */
export const BOT_FIGHT_JOIN_HP = 0.6;
export const BOT_FIGHT_JOIN_RANGE = 2600;
export const BOT_FIGHT_EXTRA = 1;
/** A jungler answers fight calls from this level on (before, it only falls behind), and never in the middle of a camp. */
export const BOT_FIGHT_JUNGLER_LEVEL = 4;
/** A fight call ends after this long without a hit, or at the latest after BOT_FIGHT_MAX_MS; then a pause (ms). */
export const BOT_FIGHT_QUIET_MS = 4000;
export const BOT_FIGHT_MAX_MS = 30_000;
export const BOT_FIGHT_COOLDOWN_MS = 12_000;
/** Boss call: party size, level and HP needed; expected loss at most this part of the party's HP. */
export const BOT_BOSS_PARTY = { min: 3, max: 4 } as const;
export const BOT_BOSS_MIN_LEVEL = 6;
export const BOT_BOSS_MIN_HP = 0.7;
export const BOT_BOSS_MAX_LOSS = 0.6;
/** The party meets within this of the boss (px), for at most BOT_BOSS_GATHER_MS; the whole call lasts at most BOT_BOSS_MAX_MS. */
export const BOT_BOSS_GATHER_RADIUS = 700;
export const BOT_BOSS_GATHER_MS = 30_000;
export const BOT_BOSS_MAX_MS = 90_000;
export const BOT_BOSS_CALL_COOLDOWN_MS = 45_000;

// ── Rift Herald (M5, boss reward) ──
/** Collision radius (client draws heralds 30px). */
export const HERALD_RADIUS = 30;
/** Melee windup (ms). */
export const HERALD_WINDUP_MS = 350;
/** TBD: herald hits on towers / nexus deal this many times its AD (it exists to push). */
export const HERALD_STRUCTURE_DAMAGE_MULT = 2;

// ── vision / bushes (M5, fog of war) ──
/** TBD: an enemy unit closer than this (center distance, px) sees into a bush without standing in it. */
export const BUSH_REVEAL_RANGE = 100;
/** TBD: a unit that dealt damage (basic / skill, not dot) is revealed in its bush for this long (ms). */
export const BUSH_ATTACK_REVEAL_MS = 1000;
/**
 * TBD: a jungle camp forgets an attacker hidden in a bush (not revealed, no monster in / next to the
 * bush) once its last hit on the camp is older than this (ms): a slow attacker still hitting from a
 * bush keeps the camp engaged, one that stops hitting and hides makes the camp reset.
 */
export const MONSTER_BUSH_FORGET_MS = 2500;
/** TBD: a camp forgets an attacker farther than JUNGLE_LEASH_RANGE from its center after this long without a hit (ms). */
export const MONSTER_FAR_FORGET_MS = 2500;
/** A walking monster that moved less than MONSTER_STUCK_MIN_MOVE px in this long is stuck (ms). */
export const MONSTER_STUCK_MS = 3000;
export const MONSTER_STUCK_MIN_MOVE = 40;
/**
 * TBD: a bot that SAW an enemy hero vanish into a bush remembers where it was last seen for this
 * long (ms) and may walk there to check the bush. Heroes that entered a bush unseen stay unknown.
 */
export const BOT_BUSH_MEMORY_MS = 2000;
/** Bot bush check: only while HP ≥ this fraction, and when the last seen point is within this distance (px). */
export const BOT_BUSH_CHECK_HP = 0.5;
export const BOT_BUSH_CHECK_RANGE = 700;
