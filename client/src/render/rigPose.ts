/**
 * Cut-out hero animation (pure logic, no Phaser): where each drawn part goes for a given view and action.
 * Units are art pixels; the origin is the feet (0, 0), y grows downwards. Angles are radians, clockwise.
 */

/** `side` and the diagonals are drawn looking right and mirrored for the left. */
export type RigView = 'front' | 'back' | 'side' | 'frontDiag' | 'backDiag';
/** Views that exist as pictures. */
export type ArtView = 'front' | 'back' | 'side' | 'front_diag' | 'back_diag';
export type RigClip =
  | 'throw' | 'slam' | 'brace' | 'ram' | 'roar' | 'launch' // bare hands
  | 'cleave' | 'chop' | 'dash' | 'flick' // blade
  | 'thrust' | 'spin' | 'hurl' | 'fetch' // spear
  | 'cast' | 'lift' // staff
  | 'shoot' | 'volley' // bow (shoot: also guns)
  | 'toss' // gun
  | 'hop';
export type PartName = 'body' | 'head' | 'armL' | 'armR' | 'footL' | 'footR' | 'weapon' | 'shield' | 'ammo';

export interface Joint { x: number; y: number }

/** Data of one hero: which files to load and where the limbs hang. */
export interface RigDef {
  /** World px per art pixel. */
  scale: number;
  /** Size of the assembled figure in art px (hp bar, click area). */
  width: number;
  height: number;
  /** Head / body files are full canvases; the feet stand on this point of the canvas. */
  feetX: number;
  feetY: number;
  /** Shoulder (top centre of the arm image) and sole (bottom centre of the foot image) per view. */
  arms: Record<RigView, readonly [Joint, Joint]>;
  feet: Record<RigView, readonly [Joint, Joint]>;
  /** Pictures of each view. A hero without diagonal pictures can reuse the other three there; `bodyScaleX` then narrows the torso. */
  art: Record<RigView, { head: ArtView; body: ArtView; headX: number; bodyScaleX: number }>;
  /** Heroes whose arms hang beside the torso: a turned arm moves this far in, so it stays on the shoulder. */
  tuck?: number;
  /** Weapon file (grip in the middle of its canvas); `hand` = distance from the shoulder to the grip. */
  weapon?: { style: 'slash' | 'spear' | 'staff' | 'bow' | 'gun'; hand: number };
  /** File of what the hand holds before a shot: arrow on the bow, throwing star, trap, grenade. */
  ammo?: 'arrow' | 'dart' | 'trap' | 'grenade';
  /** Has a `shield` file, worn on the other arm. */
  shield?: boolean;
  /** Animation of each skill slot when it goes off. */
  clips: readonly [RigClip, RigClip, RigClip];
}

/** Hero with all five views drawn. */
const ALL_VIEWS: RigDef['art'] = {
  front: { head: 'front', body: 'front', headX: 0, bodyScaleX: 1 },
  back: { head: 'back', body: 'back', headX: 0, bodyScaleX: 1 },
  side: { head: 'side', body: 'side', headX: 0, bodyScaleX: 1 },
  frontDiag: { head: 'front_diag', body: 'front_diag', headX: 0, bodyScaleX: 1 },
  backDiag: { head: 'back_diag', body: 'back_diag', headX: 0, bodyScaleX: 1 },
};

/** Feet `x` px to each side of the middle. */
const soles = (x: number): RigDef['feet'] => ({
  front: [{ x: -x, y: 0 }, { x, y: 0 }],
  back: [{ x: -x, y: 0 }, { x, y: 0 }],
  side: [{ x: 2, y: -0.5 }, { x: -2, y: 0 }],
  frontDiag: [{ x: -x, y: 0 }, { x, y: -1 }],
  backDiag: [{ x: -x, y: -1 }, { x, y: 0 }],
});
const SLIM_FEET = soles(4);

/** Shoulders `x` px to each side at height `y`; `far` / `near` = the two arms in the side view. */
const shoulders = (x: number, y: number, far: number, near: number): RigDef['arms'] => ({
  front: [{ x: -x, y }, { x, y }],
  back: [{ x: -x, y }, { x, y }],
  side: [{ x: far, y }, { x: near, y }],
  frontDiag: [{ x: 1 - x, y: y + 0.5 }, { x: x - 1, y: y - 0.5 }],
  backDiag: [{ x: 1 - x, y: y - 0.5 }, { x: x - 1, y: y + 0.5 }],
});

export const RIGS: Readonly<Record<string, RigDef>> = {
  gorrum: {
    scale: 1.5,
    width: 50,
    height: 46,
    feetX: 32,
    feetY: 61,
    arms: {
      front: [{ x: -19, y: -40 }, { x: 19, y: -40 }],
      back: [{ x: -19, y: -40 }, { x: 19, y: -40 }],
      side: [{ x: 3, y: -39 }, { x: -1, y: -40 }],
      // The arm nearer to the viewer hangs lower: left on screen seen from the front, right from behind.
      frontDiag: [{ x: -15, y: -38 }, { x: 16, y: -41 }],
      backDiag: [{ x: -16, y: -41 }, { x: 15, y: -38 }],
    },
    feet: {
      front: [{ x: -7.5, y: 0 }, { x: 7.5, y: 0 }],
      back: [{ x: -7.5, y: 0 }, { x: 7.5, y: 0 }],
      side: [{ x: 2, y: -1 }, { x: -1, y: 0 }],
      frontDiag: [{ x: -5, y: 0 }, { x: 7, y: -2 }],
      backDiag: [{ x: -7, y: -2 }, { x: 5, y: 0 }],
    },
    art: {
      front: { head: 'front', body: 'front', headX: 0, bodyScaleX: 1 },
      back: { head: 'back', body: 'back', headX: 0, bodyScaleX: 1 },
      side: { head: 'side', body: 'side', headX: 0, bodyScaleX: 1 },
      frontDiag: { head: 'front_diag', body: 'front_diag', headX: 1, bodyScaleX: 1 },
      backDiag: { head: 'back_diag', body: 'back_diag', headX: 3, bodyScaleX: 1 },
    },
    clips: ['throw', 'brace', 'slam'],
  },
  aldric: {
    scale: 1.5,
    width: 24,
    height: 34,
    feetX: 32,
    feetY: 61,
    arms: {
      front: [{ x: -9.5, y: -19 }, { x: 9.5, y: -19 }],
      back: [{ x: -9.5, y: -19 }, { x: 9.5, y: -19 }],
      side: [{ x: 3.5, y: -19 }, { x: -0.5, y: -19 }],
      frontDiag: [{ x: -8.5, y: -18.5 }, { x: 8.5, y: -19.5 }],
      backDiag: [{ x: -8.5, y: -19.5 }, { x: 8.5, y: -18.5 }],
    },
    feet: {
      front: [{ x: -4, y: 0 }, { x: 4, y: 0 }],
      back: [{ x: -4, y: 0 }, { x: 4, y: 0 }],
      side: [{ x: 2, y: -0.5 }, { x: -2, y: 0 }],
      frontDiag: [{ x: -4, y: 0 }, { x: 4, y: -1 }],
      backDiag: [{ x: -4, y: -1 }, { x: 4, y: 0 }],
    },
    art: ALL_VIEWS,
    weapon: { style: 'slash', hand: 10 },
    shield: true,
    clips: ['cleave', 'dash', 'chop'],
  },
  kage: {
    scale: 1.5,
    width: 22,
    height: 34,
    feetX: 32,
    feetY: 61,
    arms: {
      front: [{ x: -7.5, y: -19 }, { x: 7.5, y: -19 }],
      back: [{ x: -7.5, y: -19 }, { x: 7.5, y: -19 }],
      side: [{ x: 2, y: -19 }, { x: -0.5, y: -19 }],
      frontDiag: [{ x: -6.5, y: -18.5 }, { x: 6.5, y: -19.5 }],
      backDiag: [{ x: -6.5, y: -19.5 }, { x: 6.5, y: -18.5 }],
    },
    feet: SLIM_FEET,
    art: ALL_VIEWS,
    weapon: { style: 'slash', hand: 10 },
    ammo: 'dart',
    clips: ['flick', 'brace', 'cleave'],
  },
  pyra: {
    scale: 1.5,
    width: 24,
    height: 42,
    feetX: 32,
    feetY: 61,
    arms: {
      front: [{ x: -8, y: -20 }, { x: 8, y: -20 }],
      back: [{ x: -8, y: -20 }, { x: 8, y: -20 }],
      side: [{ x: 2, y: -20 }, { x: -0.5, y: -20 }],
      frontDiag: [{ x: -7, y: -19.5 }, { x: 7, y: -20.5 }],
      backDiag: [{ x: -7, y: -20.5 }, { x: 7, y: -19.5 }],
    },
    feet: SLIM_FEET,
    art: ALL_VIEWS,
    weapon: { style: 'staff', hand: 9.5 },
    clips: ['cast', 'lift', 'lift'],
  },
  elara: {
    scale: 1.5,
    width: 22,
    height: 35,
    feetX: 32,
    feetY: 61,
    arms: {
      front: [{ x: -7, y: -20 }, { x: 7, y: -20 }],
      back: [{ x: -7, y: -20 }, { x: 7, y: -20 }],
      side: [{ x: 2, y: -20 }, { x: -0.5, y: -20 }],
      frontDiag: [{ x: -6, y: -19.5 }, { x: 6, y: -20.5 }],
      backDiag: [{ x: -6, y: -20.5 }, { x: 6, y: -19.5 }],
    },
    feet: SLIM_FEET,
    art: ALL_VIEWS,
    weapon: { style: 'bow', hand: 10 },
    ammo: 'arrow',
    clips: ['volley', 'hop', 'shoot'],
  },
  thietnguu: {
    scale: 1.5,
    width: 32,
    height: 38,
    feetX: 32,
    feetY: 61,
    arms: {
      front: [{ x: -12.5, y: -23 }, { x: 12.5, y: -23 }],
      back: [{ x: -12.5, y: -23 }, { x: 12.5, y: -23 }],
      side: [{ x: 2.5, y: -23 }, { x: 0.5, y: -23 }],
      frontDiag: [{ x: -11.5, y: -22.5 }, { x: 11.5, y: -23.5 }],
      backDiag: [{ x: -11.5, y: -23.5 }, { x: 11.5, y: -22.5 }],
    },
    feet: {
      front: [{ x: -5, y: 0 }, { x: 5, y: 0 }],
      back: [{ x: -5, y: 0 }, { x: 5, y: 0 }],
      side: [{ x: 2, y: -0.5 }, { x: -2, y: 0 }],
      frontDiag: [{ x: -5, y: 0 }, { x: 5, y: -1 }],
      backDiag: [{ x: -5, y: -1 }, { x: 5, y: 0 }],
    },
    art: ALL_VIEWS,
    tuck: 5,
    clips: ['brace', 'ram', 'roar'],
  },
  ragna: {
    scale: 1.5,
    width: 24,
    height: 37,
    feetX: 32,
    feetY: 61,
    arms: {
      front: [{ x: -9.5, y: -20 }, { x: 9.5, y: -20 }],
      back: [{ x: -9.5, y: -20 }, { x: 9.5, y: -20 }],
      side: [{ x: 2.5, y: -20 }, { x: -0.5, y: -20 }],
      frontDiag: [{ x: -8.5, y: -19.5 }, { x: 8.5, y: -20.5 }],
      backDiag: [{ x: -8.5, y: -20.5 }, { x: 8.5, y: -19.5 }],
    },
    feet: SLIM_FEET,
    art: ALL_VIEWS,
    weapon: { style: 'spear', hand: 10 },
    clips: ['thrust', 'spin', 'hurl'],
  },
  vesk: {
    scale: 1.5,
    width: 26,
    height: 33,
    feetX: 32,
    feetY: 61,
    arms: shoulders(9.5, -21, 2, -1),
    feet: SLIM_FEET,
    art: ALL_VIEWS,
    tuck: 4,
    clips: ['throw', 'brace', 'roar'],
  },
  nguyetco: {
    scale: 1.5,
    width: 26,
    height: 40,
    feetX: 32,
    feetY: 61,
    arms: shoulders(8, -23, 1.5, -1.5),
    feet: soles(2.5),
    art: ALL_VIEWS,
    tuck: 3.5,
    weapon: { style: 'staff', hand: 10 },
    clips: ['cast', 'lift', 'lift'],
  },
  rex: {
    scale: 1.5,
    width: 24,
    height: 36,
    feetX: 32,
    feetY: 61,
    arms: shoulders(9.5, -20, 2.5, -0.5),
    feet: SLIM_FEET,
    art: ALL_VIEWS,
    weapon: { style: 'gun', hand: 10 },
    ammo: 'grenade',
    clips: ['shoot', 'toss', 'shoot'],
  },
  atlas7: {
    scale: 1.5,
    width: 32,
    height: 38,
    feetX: 32,
    feetY: 61,
    arms: shoulders(12.5, -23, 2.5, -0.5),
    feet: soles(5),
    art: ALL_VIEWS,
    tuck: 5,
    clips: ['launch', 'brace', 'ram'],
  },
  kharzul: {
    scale: 1.5,
    width: 24,
    height: 39,
    feetX: 32,
    feetY: 61,
    arms: shoulders(8.5, -22, 2, -1),
    feet: SLIM_FEET,
    art: ALL_VIEWS,
    weapon: { style: 'slash', hand: 11 },
    clips: ['cleave', 'roar', 'lift'],
  },
  ion: {
    scale: 1.5,
    width: 20,
    height: 34,
    feetX: 32,
    feetY: 61,
    arms: shoulders(7.5, -20, 2, -1),
    feet: soles(3),
    art: ALL_VIEWS,
    weapon: { style: 'slash', hand: 10 },
    ammo: 'trap',
    tuck: 3,
    clips: ['cleave', 'flick', 'lift'],
  },
  morghul: {
    scale: 1.5,
    width: 22,
    height: 36,
    feetX: 32,
    feetY: 61,
    arms: shoulders(8.5, -22, 2, -1),
    feet: soles(3),
    art: ALL_VIEWS,
    tuck: 4,
    weapon: { style: 'staff', hand: 10 },
    clips: ['cast', 'lift', 'lift'],
  },
  lumen: {
    scale: 1.5,
    width: 22,
    height: 38,
    feetX: 32,
    feetY: 61,
    arms: shoulders(7.5, -22, 2, -1),
    feet: soles(3),
    art: ALL_VIEWS,
    tuck: 3,
    weapon: { style: 'gun', hand: 10 },
    clips: ['shoot', 'lift', 'shoot'],
  },
};

/** Draw order, back to front. In the side view `L` is the far limb. */
export const DRAW_ORDER: Readonly<Record<RigView, readonly PartName[]>> = {
  front: ['footL', 'footR', 'body', 'armL', 'weapon', 'ammo', 'armR', 'shield', 'head'],
  back: ['shield', 'armL', 'weapon', 'ammo', 'armR', 'footL', 'footR', 'body', 'head'],
  side: ['armL', 'shield', 'footL', 'footR', 'body', 'weapon', 'ammo', 'armR', 'head'],
  frontDiag: ['armR', 'shield', 'footR', 'footL', 'body', 'armL', 'weapon', 'ammo', 'head'],
  backDiag: ['shield', 'armL', 'footL', 'footR', 'body', 'head', 'weapon', 'ammo', 'armR'],
};

/** File names (without .png) a hero needs. */
export function partFiles(rig: RigDef): string[] {
  const files = new Set(['arm', 'foot']);
  for (const a of Object.values(rig.art)) files.add(`head_${a.head}`).add(`body_${a.body}`);
  if (rig.weapon) files.add('weapon');
  if (rig.shield) files.add('shield');
  if (rig.weapon?.style === 'bow') files.add('weapon_drawn');
  if (rig.ammo) files.add(rig.ammo);
  return [...files];
}

const VIEW_ANGLE: readonly (readonly [RigView, number])[] = [
  ['back', -Math.PI / 2], ['backDiag', -Math.PI / 4], ['side', 0], ['frontDiag', Math.PI / 4], ['front', Math.PI / 2],
];
/** The current view is kept this far past its border, so it does not flicker. */
const VIEW_HOLD = 0.1;

/** View for a facing angle: the nearest of the 8 directions (left ones are mirrored). */
export function viewFor(facing: number, current: RigView | null): RigView {
  const a = Math.atan2(Math.sin(facing), Math.abs(Math.cos(facing)));
  let best: RigView = 'side';
  let bestD = Infinity;
  for (const [view, angle] of VIEW_ANGLE) {
    const d = Math.abs(a - angle) - (view === current ? VIEW_HOLD * 2 : 0);
    if (d < bestD) {
      best = view;
      bestD = d;
    }
  }
  return best;
}

/** Mirror the picture when looking left; straight up / down keeps the last side. */
export function flipFor(facing: number, current: boolean): boolean {
  const c = Math.cos(facing);
  return Math.abs(c) < 0.05 ? current : c < 0;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** Time after the hit in which the arm returns. */
const RECOVER_MS = 220;
/** Moves that travel: time shown after the arrival. */
export const LAND_MS: Partial<Record<RigClip, number>> = { dash: 140, chop: 240, hop: 120, ram: 160, fetch: 160 };
export const CLIP_MS: Readonly<Record<RigClip, number>> = {
  throw: 320, slam: 420, brace: 500, ram: 320, roar: 700, launch: 500, toss: 380, thrust: 320, spin: 480, hurl: 620, fetch: 320, cleave: 340, chop: 440, dash: 320, flick: 340, cast: 360, lift: 650, shoot: 300, volley: 360, hop: 380,
};

/** Skills shown with a ready stance while they are aimed or wound up; the others start from rest. */
const NO_STANCE: ReadonlySet<RigClip> = new Set(['brace', 'hop', 'spin']);
export const hasStance = (clip: RigClip): boolean => !NO_STANCE.has(clip);

/** Arm swing: 0 rest, -1 fully drawn back, +1 blow landed (exactly at `windupMs`). */
export function swingAt(sinceMs: number, windupMs: number): number {
  if (sinceMs < 0 || sinceMs >= windupMs + RECOVER_MS) return 0;
  const draw = windupMs * 0.65;
  if (sinceMs < draw) return -Math.sin((sinceMs / draw) * (Math.PI / 2));
  if (sinceMs < windupMs) return mix(-1, 1, (sinceMs - draw) / (windupMs - draw));
  return 1 - (sinceMs - windupMs) / RECOVER_MS;
}

/** Same timing in stages, for weapons: 0 none, 0..1 drawing back, 1..2 striking (2 = blow landed), 2..3 back to rest. */
export function stageAt(sinceMs: number, windupMs: number): number {
  if (sinceMs < 0 || sinceMs >= windupMs + RECOVER_MS) return 0;
  const draw = windupMs * 0.65;
  if (sinceMs < draw) return Math.sin((sinceMs / draw) * (Math.PI / 2));
  if (sinceMs < windupMs) return 1 + (sinceMs - draw) / (windupMs - draw);
  return 2 + (sinceMs - windupMs) / RECOVER_MS;
}

/** One-handed weapon per view: arm that holds it (always the right hand), weapon and arm angles. Weapon angle 0 = right. */
interface Hold { arm: 0 | 1; rest: number; draw: number; hit: number; armDraw: number; armHit: number }
const SLASH: Readonly<Record<RigView, Hold>> = {
  front: { arm: 0, rest: -1.9, draw: -2.2, hit: 1.9, armDraw: 2.3, armHit: -0.35 },
  back: { arm: 1, rest: -1.35, draw: 0.3, hit: -2.2, armDraw: -0.9, armHit: -2.9 },
  side: { arm: 1, rest: -0.7, draw: -2.5, hit: 0.5, armDraw: -2.7, armHit: -1.2 },
  frontDiag: { arm: 0, rest: -1.85, draw: -2.3, hit: 1.3, armDraw: 2.4, armHit: -0.8 },
  backDiag: { arm: 1, rest: -1.2, draw: -2.6, hit: 0.2, armDraw: -2.9, armHit: -1.7 },
};
/** Staff: carried upright, the crystal is thrust at the enemy. */
const STAFF: Readonly<Record<RigView, Hold>> = {
  front: { arm: 0, rest: -1.65, draw: -1.9, hit: -4.2, armDraw: 1.2, armHit: 0.5 },
  back: { arm: 1, rest: -1.5, draw: -1.1, hit: -1.7, armDraw: -0.7, armHit: -2.5 },
  side: { arm: 1, rest: -1.4, draw: -2.1, hit: -0.15, armDraw: 0.5, armHit: -1.4 },
  frontDiag: { arm: 0, rest: -1.6, draw: -2.1, hit: 0.4, armDraw: 0.9, armHit: -0.7 },
  backDiag: { arm: 1, rest: -1.45, draw: -1.7, hit: -0.7, armDraw: -0.5, armHit: -2 },
};
/** Spear: carried upright, levelled at the enemy while the arm pulls back, then driven straight ahead. */
const SPEAR: Readonly<Record<RigView, Hold>> = {
  front: { arm: 0, rest: -1.65, draw: -4.71, hit: -4.71, armDraw: 2.3, armHit: 0 },
  back: { arm: 1, rest: -1.5, draw: -1.57, hit: -1.57, armDraw: -0.3, armHit: -3 },
  side: { arm: 1, rest: -1.4, draw: 0, hit: 0, armDraw: 1.1, armHit: -1.5 },
  frontDiag: { arm: 0, rest: -1.6, draw: 0.79, hit: 0.79, armDraw: 2.2, armHit: -0.7 },
  backDiag: { arm: 1, rest: -1.45, draw: -0.79, hit: -0.79, armDraw: 0.7, armHit: -2.3 },
};
/** At rest the spear is held below its middle, so the butt stands on the ground (art px). */
const CARRY = 9;
/** Arm of the overhead throw where the thrust would start from the hip. */
const HURL_ARM: Partial<Record<RigView, number>> = { side: -3.9, backDiag: -3.7 };
/** How far the arm is stretched while a staff is aimed (1 = the push of the cast). */
const POINT = 0.7;
/** Bow: angle 0 = shoots to the right. At rest it is carried upright, a little away from the body. `other` = the arm on the string. Drawn and released at the same aim. */
const BOW: Readonly<Record<RigView, { arm: 0 | 1; rest: number; armRest: number; other: number }>> = {
  front: { arm: 0, rest: Math.PI, armRest: 0.35, other: 0.9 },
  back: { arm: 1, rest: 0, armRest: -0.35, other: 2.4 },
  side: { arm: 1, rest: 0.12, armRest: -0.85, other: -1.5 },
  frontDiag: { arm: 0, rest: Math.PI, armRest: 0.35, other: 0.3 },
  backDiag: { arm: 1, rest: 0, armRest: -0.45, other: -2.2 },
};
/** Gun: carried low across the body; aimed with both hands. `main` / `other` = arm angles while aiming. */
const GUN: Readonly<Record<RigView, { arm: 0 | 1; rest: number; main: number; other: number }>> = {
  front: { arm: 0, rest: 0.35, main: -0.3, other: 0.8 },
  back: { arm: 1, rest: -1.2, main: -2.6, other: 2.4 },
  side: { arm: 1, rest: 0.35, main: -1.3, other: -1.5 },
  frontDiag: { arm: 0, rest: 0.5, main: -0.6, other: 0.3 },
  backDiag: { arm: 1, rest: -0.6, main: -2.2, other: -2.3 },
};
/** Grenade throw with the free arm: raised, then released. */
const TOSS: Readonly<Record<RigView, readonly [number, number]>> = {
  front: [-2.5, 0.2], back: [0.6, 2.8], side: [-3.9, -1.2], frontDiag: [-2.5, -0.8], backDiag: [-3.7, -2.3],
};
/** Direction of the enemy per view (left ones are mirrored). */
const AIM: Readonly<Record<RigView, number>> = {
  front: Math.PI / 2, back: -Math.PI / 2, side: 0, frontDiag: Math.PI / 4, backDiag: -Math.PI / 4,
};
const staged = (stage: number, rest: number, draw: number, hit: number): number =>
  stage <= 1 ? mix(rest, draw, stage) : stage <= 2 ? mix(draw, hit, stage - 1) : mix(hit, rest, stage - 2);

export interface PoseInput {
  view: RigView;
  /** Walk cycle angle, and how much of it shows (0 standing, 1 walking). */
  walk: number;
  walkAmount: number;
  timeMs: number;
  /** Basic attack: `swingAt` value and the arm that strikes. */
  swing: number;
  swingArm: 0 | 1;
  /** Basic attack with a weapon: `stageAt` value. */
  stage: number;
  /** Aiming a skill or cast windup: arms lifted, 0..1, and the skill it is for. */
  raise: number;
  ready?: RigClip | null;
  clip: RigClip | null;
  /** Progress of the clip, 0..1, and the moment the blow lands / the hero arrives. */
  clipT: number;
  clipHit: number;
}

export interface PartPose { x: number; y: number; rot: number; sx: number; sy: number }
export type Pose = Record<PartName, PartPose>;

/** Arm angle pointing overhead / straight ahead. The side view swings through the front. */
const UP = 2.7;
const AHEAD = -1.6;

export function poseOf(rig: RigDef, p: PoseInput): Pose {
  const side = p.view === 'side';
  const diag = p.view === 'frontDiag' || p.view === 'backDiag';
  /** Down (+1) or up (-1) the screen for the diagonals. */
  const down = p.view === 'frontDiag' ? 1 : -1;
  const art = rig.art[p.view];
  /** Step sizes were tuned on a 46 px tall figure. */
  const m = rig.height / 46;
  const step = Math.sin(p.walk) * p.walkAmount;
  const breath = Math.sin(p.timeMs / 520) * (1 - p.walkAmount);
  const at = (j: Joint): PartPose => ({ x: j.x, y: j.y, rot: 0, sx: 1, sy: 1 });
  const out: Pose = {
    body: { x: 0, y: 0, rot: 0, sx: art.bodyScaleX, sy: 1 },
    head: { x: art.headX, y: 0, rot: 0, sx: 1, sy: 1 },
    armL: at(rig.arms[p.view][0]),
    armR: at(rig.arms[p.view][1]),
    footL: at(rig.feet[p.view][0]),
    footR: at(rig.feet[p.view][1]),
    weapon: at({ x: 0, y: 0 }),
    shield: at({ x: 0, y: 0 }),
    // only seen in the hand before a shot
    ammo: { x: 0, y: 0, rot: 0, sx: 0, sy: 0 },
  };

  // Walk: feet alternate, arms counter-swing, the torso rises between steps.
  const legs = [out.footL, out.footR];
  legs.forEach((f, i) => {
    const s = i === 0 ? step : -step;
    f.y -= Math.max(0, s) * 4 * m;
    if (side) f.x += Math.cos(p.walk) * (i === 0 ? -5 : 5) * p.walkAmount * m;
    else if (diag) {
      const stride = Math.cos(p.walk) * (i === 0 ? -1 : 1) * p.walkAmount * m;
      f.x += stride * 3.5;
      f.y += stride * 2 * down;
    }
  });
  const lift = Math.abs(step) * 1.5 * m - breath * 0.6;
  const arms = [out.armL, out.armR];
  arms.forEach((a, i) => {
    a.y -= lift;
    if (side) a.rot += Math.cos(p.walk) * (i === 0 ? -0.4 : 0.4) * p.walkAmount;
    else if (diag) a.rot += Math.cos(p.walk) * (i === 0 ? 0.28 : -0.28) * p.walkAmount;
    else a.y += (i === 0 ? step : -step) * 2;
  });
  out.body.y -= lift;
  out.head.y -= lift + breath * 0.4;
  if (!side) out.body.rot = out.head.rot = step * 0.03;

  // `v`: 0 rest, 1 blow landed. Front hits towards the viewer (lower and bigger), back hits up the screen.
  const strike = (a: PartPose, i: number, v: number): void => {
    const sign = i === 0 ? 1 : -1;
    if (side) a.rot = mix(a.rot, AHEAD, v);
    else if (diag) {
      a.rot = mix(a.rot, down > 0 ? -0.9 : -2.3, v);
      a.sx = a.sy = 1 + 0.12 * v * down;
    }
    else if (p.view === 'front') {
      a.rot = mix(a.rot, -0.3 * sign, v);
      a.y += 5 * v;
      a.sx = a.sy = 1 + 0.25 * v;
    } else a.rot = mix(a.rot, UP * sign, v);
  };
  const overhead = (a: PartPose, i: number, v: number): void => {
    a.rot = mix(a.rot, side ? -UP : UP * (i === 0 ? 1 : -1), v);
  };

  if (p.clip === 'hop') poseHop(p, out);
  if (rig.weapon?.style === 'bow') {
    poseBow(rig.weapon, p, out);
    return out;
  }
  if (rig.weapon?.style === 'gun') {
    poseGun(rig, rig.weapon, p, out);
    return out;
  }
  if (rig.weapon) {
    poseWeapon(rig, rig.weapon, p, out);
    return out;
  }

  if (p.swing !== 0) {
    const a = arms[p.swingArm]!;
    if (p.swing < 0) a.rot = mix(a.rot, side || diag ? 1 : p.swingArm === 0 ? 1 : -1, -p.swing);
    else strike(a, p.swingArm, p.swing);
    const twist = (side ? 0.1 : 0.05 * (p.swingArm === 0 ? 1 : -1)) * p.swing;
    out.body.rot += twist;
    out.head.rot += twist;
  }

  if (p.clip) {
    const t = clamp01(p.clipT);
    if (p.clip === 'ram') {
      poseRam(rig, p, out, t < p.clipHit ? Math.min(1, t / (p.clipHit * 0.2)) : 1 - (t - p.clipHit) / (1 - p.clipHit), true);
    } else if (p.clip === 'roar') {
      poseRoar(p, out);
    } else if (p.clip === 'launch') {
      // One arm shot straight ahead and held there while the hook flies.
      strike(arms[1]!, 1, Math.min(1, t / 0.15) * (1 - clamp01((t - 0.6) / 0.4)));
    } else if (p.clip === 'brace') {
      // Fists pulled in and the body hunkered down.
      const v = Math.sin(t * Math.PI);
      arms.forEach((a) => {
        a.x *= 1 - 0.3 * v;
        a.y += 2 * v;
      });
      out.body.sy = 1 - 0.08 * v;
      out.body.sx *= 1 + 0.05 * v;
      out.head.y += 5 * v;
    } else {
      // From overhead down to the blow in the first third, then back to rest.
      const fall = clamp01(t / 0.3);
      const rest = clamp01((t - 0.3) / 0.7);
      const hit = fall * (1 - rest);
      arms.forEach((a, i) => {
        if (fall < 1) overhead(a, i, 1 - fall);
        strike(a, i, hit);
        if (p.clip === 'slam' && !side) {
          a.rot *= 1 - hit;
          a.y += 3 * hit;
        }
      });
      const bend = p.clip === 'slam' ? 1 : 0.4;
      out.body.sy = 1 - 0.1 * hit * bend;
      out.head.y += 5 * hit * bend;
      if (side) out.body.rot += 0.1 * hit;
    }
  } else if (p.raise > 0 && p.ready === 'ram') {
    poseRam(rig, p, out, p.raise * 0.5, false);
  } else if (p.raise > 0 && p.ready === 'launch') {
    arms[1]!.rot = mix(arms[1]!.rot, side || diag ? 1 : -1, p.raise);
  } else if (p.raise > 0) {
    arms.forEach((a, i) => overhead(a, i, p.raise));
    out.head.y -= p.raise;
  }
  tuckArms(rig, p, out);
  return out;
}

/** Turned arms move in over the shoulders (see `RigDef.tuck`), but never past the neck. */
function tuckArms(rig: RigDef, p: PoseInput, out: Pose): void {
  if (!rig.tuck || p.view === 'side') return;
  for (const a of [out.armL, out.armR]) {
    const v = clamp01((Math.abs(a.rot) - 0.3) / 0.5);
    const x = Math.abs(a.x);
    a.x = Math.sign(a.x) * Math.max(Math.min(x, 4.5), x - rig.tuck * v);
    a.y += 1.5 * v;
  }
}

/** Arms flung from overhead out to the sides, chest out, head shaking. Returns how much of it shows. */
function poseRoar(p: PoseInput, out: Pose): number {
  const side = p.view === 'side';
  const t = clamp01(p.clipT);
  const open = Math.min(1, t / 0.15);
  const v = 1 - clamp01((t - 0.65) / 0.35);
  [out.armL, out.armR].forEach((a, i) => {
    const sign = i === 0 ? 1 : -1;
    const wide = side ? -sign : 1.15 * sign;
    a.rot = mix(a.rot, mix(side ? -UP : UP * sign, wide, open), v);
  });
  const push = open * v;
  out.body.sx *= 1 + 0.06 * push;
  out.body.sy = 1 + 0.03 * push;
  out.head.x += (Math.sin(t * 70) * 0.7 + (side ? 1.5 : 0)) * push;
  out.head.y -= push;
  return v;
}

/** Bull charge: head down, body thrown forward, fists swept back. `v` 0..1; `run` = legs in a long lunge. */
function poseRam(rig: RigDef, p: PoseInput, out: Pose, v: number, run: boolean): void {
  const aim = AIM[p.view];
  const fx = Math.cos(aim);
  const side = p.view === 'side';
  out.body.rot += 0.3 * fx * v;
  out.body.sy = 1 - 0.08 * v;
  out.head.rot += 0.25 * fx * v;
  out.head.x += 2.5 * fx * v;
  out.head.y += 5 * v;
  [out.armL, out.armR].forEach((a, i) => {
    const sign = i === 0 ? 1 : -1;
    a.rot = mix(a.rot, side ? 1.2 : fx > 0 ? 0.9 : 0.8 * sign, v);
    a.x += 6.5 * fx * v;
    a.y += 2 * v;
  });
  if (run) lunge(rig, p, side || p.view === 'backDiag' || p.view === 'back' ? [out.footL, out.footR] : [out.footR, out.footL], v);
}

/** Legs in a long step along the aim, front leg first. */
function lunge(rig: RigDef, p: PoseInput, legs: readonly [PartPose, PartPose], v: number): void {
  const fx = Math.cos(AIM[p.view]);
  const fy = Math.sin(AIM[p.view]);
  legs.forEach((f, i) => {
    const s = i === 0 ? 1 : -1;
    f.x = mix(f.x, f.x + s * 4 * fx, v);
    f.y = mix(f.y, rig.feet[p.view][0].y + s * 1.5 * fy - (s < 0 ? 1.5 : 0), v);
    f.rot = (s < 0 ? 0.5 : -0.25) * fx * v;
  });
}

/** Jump away: legs tucked up, body leaning back, everything off the ground until the landing. */
function poseHop(p: PoseInput, out: Pose): void {
  const t = clamp01(p.clipT);
  const v = t < p.clipHit ? Math.sin((t / p.clipHit) * Math.PI) : 0;
  for (const name of ['body', 'head', 'armL', 'armR'] as const) out[name].y -= 7 * v;
  out.footL.y -= 10 * v;
  out.footR.y -= 8 * v;
  if (p.view === 'side') {
    out.body.rot -= 0.12 * v;
    out.head.rot -= 0.12 * v;
    out.footL.rot = -0.5 * v;
    out.footR.rot = -0.3 * v;
  }
}

/** Bow hero: aim and pull while winding up, let go when the arrow leaves, lower the bow. */
function poseBow(weapon: NonNullable<RigDef['weapon']>, p: PoseInput, out: Pose): void {
  const hold = BOW[p.view];
  const main = hold.arm === 0 ? out.armL : out.armR;
  const other = hold.arm === 0 ? out.armR : out.armL;
  const t = clamp01(p.clipT);
  // 0..1 drawing, 1..2 held, 2..3 released (skills go off at the release)
  let stage = p.stage;
  if (p.clip === 'shoot' || p.clip === 'volley') stage = 2 + t;
  else if (stage === 0 && p.raise > 0) stage = p.raise;
  // Into the aim quickly, and out of it only in the second half of the return.
  const up = stage <= 0 ? 0 : stage < 1 ? Math.min(1, stage * 1.6) : stage <= 2 ? 1 : 1 - clamp01((stage - 2.4) / 0.6);
  const pull = stage <= 0 || stage >= 2 ? 0 : Math.min(1, stage);
  // An arrow rain is shot at the sky.
  const sky = p.clip === 'volley' || (!p.clip && p.stage === 0 && p.ready === 'volley') ? -0.9 : 0;
  const aim = AIM[p.view] + sky * Math.max(0, Math.cos(AIM[p.view]));
  const angle = mix(hold.rest + main.rot * 0.3, aim, up);
  main.rot = mix(main.rot * 0.5 + hold.armRest, aim - Math.PI / 2, up);
  other.rot = mix(other.rot, hold.other, up);
  other.sy = 1 - 0.4 * pull;
  const x = main.x - Math.sin(main.rot) * weapon.hand;
  const y = main.y + Math.cos(main.rot) * weapon.hand;
  Object.assign(out.weapon, { x, y, rot: angle });
  if (pull > 0.1) {
    const back = 1 - 5 * pull;
    out.ammo = { x: x + Math.cos(angle) * back, y: y + Math.sin(angle) * back, rot: angle, sx: 1, sy: 1 };
  }
}

/** Gunner: gun up and aimed while winding up or firing, kicked back by each shot; grenades fly from the free hand. */
function poseGun(rig: RigDef, weapon: NonNullable<RigDef['weapon']>, p: PoseInput, out: Pose): void {
  const hold = GUN[p.view];
  const main = hold.arm === 0 ? out.armL : out.armR;
  const other = hold.arm === 0 ? out.armR : out.armL;
  const t = clamp01(p.clipT);
  const stage = p.clip === 'shoot' ? 2 + t : p.stage;
  let up = stage <= 0 ? 0 : stage < 1 ? Math.min(1, stage * 1.6) : 1 - clamp01((stage - 2.5) / 0.5);
  const kick = stage >= 2 ? 1 - clamp01((stage - 2) / 0.4) : 0;
  const tossing = p.clip === 'toss' || (!p.clip && p.ready === 'toss');
  if (p.raise > 0 && !tossing && p.ready !== 'lift') up = Math.max(up, p.raise);
  if (p.stage === 0 && tossing) {
    const [draw, hit] = TOSS[p.view];
    if (p.clip) other.rot = t < 0.25 ? mix(draw, hit, t / 0.25) : mix(hit, other.rot, (t - 0.25) / 0.75);
    else other.rot = mix(other.rot, draw, p.raise);
    if (!p.clip && p.raise > 0.15) {
      out.ammo = { x: other.x - Math.sin(other.rot) * weapon.hand, y: other.y + Math.cos(other.rot) * weapon.hand, rot: 0, sx: 0.85, sy: 0.85 };
    }
  }
  const aim = AIM[p.view];
  let angle = mix(hold.rest + main.rot * 0.3, aim, up);
  main.rot = mix(main.rot * 0.5, hold.main, up);
  // The gun is held close to the chest: bent arm, shoulder turned in.
  main.sy = 1 - 0.3 * up;
  main.x *= 1 - 0.35 * up;
  other.rot = mix(other.rot, hold.other, up);
  if (p.clip === 'lift') {
    const v = Math.min(1, t / 0.15) * (1 - clamp01((t - 0.6) / 0.4));
    angle = mix(angle, -Math.PI / 2, v);
    main.rot = mix(main.rot, p.view === 'side' || hold.arm === 1 ? -2.5 : 2.5, v);
    out.head.y -= v;
  }
  tuckArms(rig, p, out);
  const lean = 0.06 * kick * Math.cos(aim);
  out.body.rot -= lean;
  out.head.rot -= lean;
  Object.assign(out.weapon, {
    x: main.x - Math.sin(main.rot) * weapon.hand * main.sy - Math.cos(aim) * 3 * kick,
    y: main.y + Math.cos(main.rot) * weapon.hand * main.sy - Math.sin(aim) * 3 * kick,
    rot: angle,
  });
}

/** Attacks and skills of a hero with a blade or staff, then the weapon and shield placed in the hands. */
function poseWeapon(
  rig: RigDef, weapon: NonNullable<RigDef['weapon']>, p: PoseInput, out: Pose,
): void {
  const spear = weapon.style === 'spear';
  const hold = (weapon.style === 'staff' ? STAFF : spear ? SPEAR : SLASH)[p.view];
  const main = hold.arm === 0 ? out.armL : out.armR;
  const other = hold.arm === 0 ? out.armR : out.armL;
  const side = p.view === 'side';
  const t = clamp01(p.clipT);

  /** Aiming, or waiting for the cast time. */
  const aiming = p.clip === null && p.stage === 0 && p.raise > 0;
  // A staff is levelled at the target while aiming and pushed forward when the spell leaves.
  const point = weapon.style === 'staff' && (p.clip === 'cast' || (aiming && p.ready !== 'lift'));
  let stage = p.stage;
  let hit = hold.hit;
  const throwing = p.clip === 'hurl' || (!p.clip && p.stage === 0 && p.ready === 'hurl');
  const armDraw = (throwing ? HURL_ARM[p.view] : undefined) ?? hold.armDraw;
  /** How far the shaft slides through the hand along the aim. */
  let slide = spear ? CARRY : 0;
  if (point || (aiming && p.ready === 'lift')) stage = 0;
  else if (p.clip === 'cleave' || p.clip === 'chop' || p.clip === 'flick' || p.clip === 'thrust' || p.clip === 'hurl') {
    // Already drawn back when the skill goes off; a cleave swings further through.
    stage = t < p.clipHit ? 1 + (t / p.clipHit) ** (p.clip === 'chop' ? 3 : 1) : 2 + (t - p.clipHit) / (1 - p.clipHit);
    if (p.clip === 'cleave') hit += Math.sign(hold.hit - hold.draw) * 0.7;
  } else if (stage === 0 && p.raise > 0) stage = p.raise;

  let angle = hold.rest + main.rot * 0.5;
  if (stage > 0) {
    angle = staged(stage, angle, hold.draw, hit);
    main.rot = staged(stage, main.rot, armDraw, hold.armHit);
    // A raised arm moves in over the shoulder, so no gap opens.
    main.x *= 1 - 0.25 * Math.min(1, Math.abs(main.rot) / 2);
    // Turn into the blow.
    const force = staged(stage, 0, -1, 1);
    const twist = (side ? 0.12 : hold.arm === 0 ? -0.06 : 0.06) * force;
    out.body.rot += twist;
    out.head.rot += twist;
    if (spear) {
      slide = staged(stage, CARRY, -4, p.clip === 'thrust' ? 8 : 4);
      other.rot = mix(other.rot, side ? -0.9 : hold.arm === 0 ? 0.3 : -0.3, Math.min(1, Math.abs(force)));
      if (p.clip === 'thrust') lunge(rig, p, hold.arm === 0 ? [out.footR, out.footL] : [out.footL, out.footR], Math.max(0, force));
    }
    if (p.clip === 'chop') {
      const v = Math.max(0, force);
      out.body.sy = 1 - 0.1 * v;
      out.head.y += 2 * v;
    }
  }
  if (point) {
    const reach = aiming ? POINT * p.raise : t < p.clipHit ? mix(POINT, 1, t / p.clipHit) : 1 - (t - p.clipHit) / (1 - p.clipHit);
    angle = mix(angle, hold.hit, Math.min(1, reach / POINT));
    main.rot = mix(main.rot, hold.armHit, reach);
    const lean = 0.06 * reach * Math.cos(AIM[p.view]);
    out.body.rot += lean;
    out.head.rot += lean;
  }
  if (p.clip === 'dash' || p.clip === 'fetch') {
    // Blade levelled at the enemy for the whole run, body thrown forward, legs in a long lunge.
    const v = t < p.clipHit ? Math.min(1, t / (p.clipHit * 0.2)) : 1 - (t - p.clipHit) / (1 - p.clipHit);
    const aim = AIM[p.view];
    angle = mix(angle, aim, v);
    main.rot = mix(main.rot, aim - Math.PI / 2, v);
    main.x *= 1 - 0.5 * v;
    other.rot = mix(other.rot, side ? 0.7 : hold.arm === 0 ? -0.4 : 0.4, v);
    const fx = Math.cos(aim);
    out.body.rot += 0.25 * fx * v;
    out.head.rot += 0.12 * fx * v;
    out.head.x += 6 * fx * v;
    out.head.y += 2.5 * v;
    main.x += 4 * fx * v;
    other.x += 3 * fx * v;
    lunge(rig, p, hold.arm === 0 ? [out.footR, out.footL] : [out.footL, out.footR], v);
  }

  if (p.clip === 'spin') {
    // Spear held out while the figure itself whirls round (`spinAt` turns the view).
    const v = Math.min(1, t / 0.12, (1 - t) / 0.12);
    angle = mix(angle, hold.hit, v);
    main.rot = mix(main.rot, hold.armHit, v);
    other.rot = mix(other.rot, side ? 0.9 : hold.arm === 0 ? -1 : 1, v);
    // the free arm moves in over the shoulder, so no gap opens
    other.x *= 1 - 0.3 * v;
    out.body.sy = 1 - 0.08 * v;
    out.head.y += 2 * v;
    slide = mix(slide, 4, v);
  }

  if (p.clip === 'roar') angle = mix(angle, side ? -2.2 : hold.arm === 0 ? -2.6 : -0.6, poseRoar(p, out));
  if (p.clip === 'lift' || (aiming && p.ready === 'lift')) {
    // Staff held high for the big spells (already while aiming them), then lowered.
    const v = aiming ? p.raise : Math.min(1, t / 0.06) * (1 - clamp01((t - 0.6) / 0.4));
    angle = mix(angle, -Math.PI / 2, v);
    main.rot = mix(main.rot, side ? -2.5 : hold.arm === 0 ? 2.5 : -2.5, v);
    out.head.y -= v;
  } else if (p.clip === 'brace') {
    const v = Math.sin(t * Math.PI);
    out.body.sy = 1 - 0.14 * v;
    out.head.y += 3 * v;
    out.armL.y += 2 * v;
    out.armR.y += 2 * v;
  }

  tuckArms(rig, p, out);
  const hand = (a: PartPose): Joint => ({ x: a.x - Math.sin(a.rot) * weapon.hand * a.sy, y: a.y + Math.cos(a.rot) * weapon.hand * a.sy });
  Object.assign(out.weapon, hand(main), { rot: angle });
  out.weapon.x += Math.cos(angle) * slide;
  out.weapon.y += Math.sin(angle) * slide;
  // Thrown away, then picked up again where it landed.
  if ((p.clip === 'hurl' && t < 1) || (p.clip === 'fetch' && t < p.clipHit)) out.weapon.sx = out.weapon.sy = 0;
  // Throwing star: the blade is put away while the star is in the hand and until the throw is over.
  const holds = !p.clip && p.stage === 0 && p.ready === 'flick' && p.raise > 0.15;
  if (holds) out.ammo = { ...hand(main), rot: 0.4, sx: 0.85, sy: 0.85 };
  if (holds || (p.clip === 'flick' && t < 0.8)) out.weapon.sx = out.weapon.sy = 0;
  // The shield faces forward: narrow from the side, pushed out where the body would hide it.
  const h = hand(other);
  out.shield.x = h.x + (side ? 5 : p.view === 'frontDiag' ? 2 : 0);
  out.shield.y = h.y - 3;
  out.shield.sx = side ? 0.5 : p.view === 'frontDiag' || p.view === 'backDiag' ? 0.8 : 1;
}

/** Extra facing angle of a whirling figure: two full turns over the clip. */
export const spinAt = (clip: RigClip | null, t: number): number => (clip === 'spin' ? clamp01(t) * Math.PI * 4 : 0);

/** Servant drawn as one picture: lean (radians, + = forward) from its walk and its blow (`swingAt` value). */
export function servantLean(walkPhase: number, swing: number): number {
  return swing !== 0 ? swing * (swing > 0 ? 0.45 : 0.3) : Math.sin(walkPhase) * 0.1;
}

/** Flight time of a dash or leap announced by a castFx event, 0 for everything else. */
export function travelTime(ev: { kind: string; from: Joint; to?: Joint; speed?: number; durationMs?: number }): number {
  if (ev.kind !== 'dash' && ev.kind !== 'leapToTarget') return 0;
  if (ev.durationMs) return ev.durationMs;
  return ev.to && ev.speed ? (Math.hypot(ev.to.x - ev.from.x, ev.to.y - ev.from.y) / ev.speed) * 1000 : 0;
}
