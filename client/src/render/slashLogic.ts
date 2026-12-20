import { HEROES, JUNGLE_CAMPS, type CastFxEvent, type DamageEvent, type SkillDef } from '@rift/shared';
import { walkTree } from './skillLogic';

/**
 * Pure decisions for the slash effects: which events draw a slash and with what geometry.
 * Everything is derived from event fields and declarative data (BasicAttackDef, SkillDef), never from hero names.
 */

export interface SlashPlan {
  /** Pivot of the arc (world px). */
  x: number;
  y: number;
  /** Direction of the swing, radians (attacker -> target). */
  angle: number;
  /** Arc radius, px. */
  radius: number;
  /** Total sweep, radians. */
  sweep: number;
  /** Stroke width, px. */
  width: number;
  /** Large / heavy hit: bosses and big monsters (thicker, adds a second arc). */
  heavy: boolean;
}

export interface AttackerLike {
  kind: string;
  defId: string;
  x: number;
  y: number;
  radius?: number;
}

const MELEE_MONSTER = new Map<string, boolean>();
for (const camp of Object.values(JUNGLE_CAMPS)) for (const m of camp.monsters) MELEE_MONSTER.set(m.id, m.basicAttack.type === 'melee');

const MELEE_SUMMON = new Map<string, boolean>();
for (const hero of Object.values(HEROES)) for (const s of hero.summons ?? []) MELEE_SUMMON.set(s.id, s.basicAttack.type === 'melee');

/** Damage sources that are a plain attack of a unit (towers, DoTs and skills are not slashes). */
export function isAttackSource(source: DamageEvent['source']): boolean {
  return source === 'basic' || source === 'minion' || source === 'monster';
}

/** True when this unit's basic attack is a melee hit (ranged ones keep their projectile). */
export function isMeleeAttacker(a: { kind: string; defId: string }): boolean {
  switch (a.kind) {
    case 'hero': {
      const def = HEROES[a.defId];
      return def ? def.basicAttack.type === 'melee' : false;
    }
    case 'minion':
      return a.defId !== 'ranged';
    case 'herald':
      return true;
    case 'monster':
    case 'boss':
      return MELEE_MONSTER.get(a.defId) ?? true;
    case 'summon':
      return MELEE_SUMMON.get(a.defId) ?? false;
    default:
      return false;
  }
}

/** Arc radius from the attacker's body radius: small minions ~44px, bosses clamp at 150px. */
export function slashRadius(bodyRadius: number): number {
  return Math.min(150, Math.max(40, bodyRadius * 1.5 + 14));
}

/** Slash for one damage event, or null when the event is not a melee attack (or the attacker is not visible). */
export function basicSlashPlan(ev: Pick<DamageEvent, 'source' | 'x' | 'y'>, attacker: AttackerLike | undefined): SlashPlan | null {
  if (!attacker || !isAttackSource(ev.source) || !isMeleeAttacker(attacker)) return null;
  const dx = ev.x - attacker.x;
  const dy = ev.y - attacker.y;
  if (dx === 0 && dy === 0) return null;
  const angle = Math.atan2(dy, dx);
  const body = attacker.radius ?? 20;
  const radius = slashRadius(body);
  const heavy = attacker.kind === 'boss' || body >= 55;
  // Pivot sits between the two bodies so the crescent wraps the target's near side.
  const dist = Math.hypot(dx, dy);
  const pull = Math.min(dist, radius * 0.55);
  return {
    x: ev.x - Math.cos(angle) * pull,
    y: ev.y - Math.sin(angle) * pull,
    angle,
    radius,
    sweep: heavy ? 2.1 : 1.7,
    width: heavy ? 9 : attacker.kind === 'hero' ? 6 : 4,
    heavy,
  };
}

/** Skill visuals that already look like a blade stroke or a shockwave: no extra slash on top. */
const OWN_LOOK = new Set([
  'slash', 'bloodSlash', 'shadowClaw', 'spearSpin', 'spearThrust', 'assassinate', 'laserBlade',
  'earthquake', 'lionRoar', 'demonRoar', 'goldenBell', 'stoneSkin',
]);

export type SkillSlash =
  | { type: 'arc'; x: number; y: number; angle: number; radius: number; sweep: number }
  | { type: 'spin'; x: number; y: number; radius: number }
  | { type: 'lunge'; x: number; y: number; toX: number; toY: number };

/** True when any effect in the skill deals damage. */
export function skillDealsDamage(skill: SkillDef): boolean {
  let hit = false;
  walkTree(skill.actions, (n) => {
    if (n.type === 'damage') hit = true;
  });
  return hit;
}

const SELF_EPS = 8;
const MAX_SPIN_RADIUS = 420;

/**
 * Melee-skill slash from the cast event shape: cones sweep over their own angle and range, self-centred circles spin 360,
 * damaging dashes / leaps get a lunge streak. Requires a melee caster and a damaging skill; skips fx that draw their own slash.
 */
export function skillSlashPlan(ev: CastFxEvent, skill: SkillDef | undefined, casterMelee: boolean): SkillSlash | null {
  if (!skill || !casterMelee || ev.slot === 0) return null;
  if (ev.fx && OWN_LOOK.has(ev.fx)) return null;
  if (!skillDealsDamage(skill)) return null;
  const to = ev.to ?? ev.from;
  switch (ev.kind) {
    case 'cone': {
      const r = ev.radius ?? 0;
      if (r <= 0) return null;
      return { type: 'arc', x: ev.from.x, y: ev.from.y, angle: Math.atan2(to.y - ev.from.y, to.x - ev.from.x), radius: r, sweep: ((ev.angleDeg ?? 90) * Math.PI) / 180 };
    }
    case 'circle': {
      const r = ev.radius ?? 0;
      const self = Math.hypot(to.x - ev.from.x, to.y - ev.from.y) < SELF_EPS;
      if (!self || r <= 0 || r > MAX_SPIN_RADIUS) return null;
      return { type: 'spin', x: ev.from.x, y: ev.from.y, radius: r };
    }
    case 'dash':
    case 'leapToTarget':
      if (Math.hypot(to.x - ev.from.x, to.y - ev.from.y) < 30) return null;
      return { type: 'lunge', x: ev.from.x, y: ev.from.y, toX: to.x, toY: to.y };
    default:
      return null;
  }
}

/** Caster of a castFx is a melee hero (`heroId` falls back to `defId`, like the rest of the client). */
export function casterIsMelee(casterId: string, heroes: readonly { id: string; defId: string; heroId?: string }[]): boolean {
  const h = heroes.find((x) => x.id === casterId);
  return !!h && isMeleeAttacker({ kind: 'hero', defId: h.heroId || h.defId });
}
