import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { DRAW_ORDER, RIGS, flipFor, partFiles, poseOf, servantLean, spinAt, stageAt, swingAt, travelTime, viewFor, type PoseInput } from './rigPose';

const rig = RIGS.gorrum!;
const rest: PoseInput = {
  view: 'front', walk: 0, walkAmount: 0, timeMs: 0, swing: 0, swingArm: 1, stage: 0, raise: 0, clip: null, clipT: 0, clipHit: 0.35,
};

describe('viewFor', () => {
  it('picks the view from the facing angle (y down)', () => {
    expect(viewFor(0, null)).toBe('side');
    expect(viewFor(Math.PI, null)).toBe('side');
    expect(viewFor(Math.PI / 2, null)).toBe('front');
    expect(viewFor(-Math.PI / 2, null)).toBe('back');
  });
  it('has its own view for the four diagonals', () => {
    const at = (x: number, y: number) => [viewFor(Math.atan2(y, x), null), flipFor(Math.atan2(y, x), false)];
    expect(at(1, 1)).toEqual(['frontDiag', false]);
    expect(at(-1, 1)).toEqual(['frontDiag', true]);
    expect(at(1, -1)).toEqual(['backDiag', false]);
    expect(at(-1, -1)).toEqual(['backDiag', true]);
  });
  it('keeps the current view around a border', () => {
    const border = Math.PI / 8;
    expect(viewFor(border + 0.03, 'side')).toBe('side');
    expect(viewFor(border + 0.03, null)).toBe('frontDiag');
    expect(viewFor(border - 0.03, 'frontDiag')).toBe('frontDiag');
  });
  it('mirrors when looking left', () => {
    expect(flipFor(Math.PI, false)).toBe(true);
    expect(flipFor(0, true)).toBe(false);
    expect(flipFor(Math.PI / 2, true)).toBe(true);
  });
});

describe('swingAt', () => {
  it('draws back, lands at the windup time and returns to rest', () => {
    expect(swingAt(-1, 300)).toBe(0);
    expect(swingAt(190, 300)).toBeLessThan(-0.9);
    expect(swingAt(300, 300)).toBe(1);
    expect(swingAt(600, 300)).toBe(0);
  });
});

describe('poseOf', () => {
  it('stands on its joints at rest', () => {
    const p = poseOf(rig, rest);
    expect(p.armL).toMatchObject({ x: -19, y: -40, rot: 0 });
    expect(p.footR).toMatchObject({ x: 7.5, y: 0 });
  });
  it('lifts one foot at a time while walking', () => {
    const p = poseOf(rig, { ...rest, walk: Math.PI / 2, walkAmount: 1 });
    expect(p.footL.y).toBeLessThan(0);
    expect(p.footR.y).toBeCloseTo(0);
  });
  it('punches ahead with one arm in the side view', () => {
    const p = poseOf(rig, { ...rest, view: 'side', swing: 1 });
    expect(p.armR.rot).toBeCloseTo(-1.6);
    expect(p.armL.rot).toBe(0);
  });
  it('every clip starts and ends near the rest pose or the raised arms', () => {
    for (const clip of ['throw', 'slam', 'brace'] as const) {
      const end = poseOf(rig, { ...rest, clip, clipT: 1 });
      expect(end.armL.rot).toBeCloseTo(0);
      expect(end.body.sy).toBeCloseTo(1);
    }
    const start = poseOf(rig, { ...rest, clip: 'slam', clipT: 0 });
    expect(start.armL.rot).toBeCloseTo(poseOf(rig, { ...rest, raise: 1 }).armL.rot);
  });
  it('has every picture it needs on disk', () => {
    for (const [id, r] of Object.entries(RIGS)) {
      for (const f of partFiles(r)) expect(existsSync(new URL(`../../public/heroes/${id}/parts/${f}.png`, import.meta.url)), `${id}/${f}`).toBe(true);
    }
  });
  it('draws every part once in each view', () => {
    for (const order of Object.values(DRAW_ORDER)) expect([new Set(order).size, order.length]).toEqual([9, 9]);
  });
});

describe('weapons', () => {
  const aldric = RIGS.aldric!;
  const views = ['front', 'back', 'side', 'frontDiag', 'backDiag'] as const;
  /** Direction of the enemy in each view (left ones are mirrored). */
  const aim = { front: Math.PI / 2, back: -Math.PI / 2, side: 0, frontDiag: Math.PI / 4, backDiag: -Math.PI / 4 };

  it('lands the blow exactly at the windup time', () => {
    expect(stageAt(-1, 250)).toBe(0);
    expect(stageAt(250, 250)).toBe(2);
    expect(stageAt(600, 250)).toBe(0);
  });
  it('points the blade roughly at the enemy when the blow lands', () => {
    for (const view of views) {
      const p = poseOf(aldric, { ...rest, view, stage: 2 });
      expect(Math.cos(p.weapon.rot - aim[view]), view).toBeGreaterThan(0.5);
    }
  });
  it('keeps the grip in the hand', () => {
    for (const view of views) {
      const p = poseOf(aldric, { ...rest, view, stage: 1.5 });
      const arm = view === 'front' || view === 'frontDiag' ? p.armL : p.armR;
      expect(Math.hypot(p.weapon.x - arm.x, p.weapon.y - arm.y)).toBeCloseTo(10);
    }
  });
  it('levels the blade at the enemy during the whole dash', () => {
    for (const view of views) {
      for (const clipT of [0.2, 0.4, 0.6]) {
        const p = poseOf(aldric, { ...rest, view, clip: 'dash', clipT, clipHit: 0.65 });
        expect(p.weapon.rot, view).toBeCloseTo(aim[view]);
      }
    }
  });
  it('staff and bow point at the enemy when the shot leaves, with the grip in the hand', () => {
    for (const id of ['pyra', 'elara', 'ragna', 'nguyetco', 'morghul', 'rex', 'lumen']) {
      const r = RIGS[id]!;
      for (const view of views) {
        const p = poseOf(r, { ...rest, view, stage: 2 });
        expect(Math.cos(p.weapon.rot - aim[view]), `${id} ${view}`).toBeGreaterThan(0.5);
        const arm = view === 'front' || view === 'frontDiag' ? p.armL : p.armR;
        // a spear slides through the hand in the thrust, a gun kicks back in it
        if (r.weapon!.style === 'staff' || r.weapon!.style === 'bow') expect(Math.hypot(p.weapon.x - arm.x, p.weapon.y - arm.y)).toBeCloseTo(r.weapon!.hand);
      }
    }
  });
  it('a staff points at the enemy while a skill is aimed and until it is cast', () => {
    for (const id of ['pyra', 'nguyetco', 'morghul']) for (const view of views) {
      const angle = (o: Partial<PoseInput>) => Math.cos(poseOf(RIGS[id]!, { ...rest, view, ...o }).weapon.rot - aim[view]);
      expect(angle({ raise: 1, ready: 'cast' }), `${id} ${view} aiming`).toBeGreaterThan(0.8);
      expect(angle({ clip: 'cast', clipT: 0 }), `${id} ${view} start`).toBeGreaterThan(0.8);
      expect(angle({ clip: 'cast', clipT: 0.35 }), `${id} ${view} cast`).toBeGreaterThan(0.8);
    }
  });
  it('shows an arrow only while the bow is drawn', () => {
    const at = (stage: number) => poseOf(RIGS.elara!, { ...rest, view: 'side', stage }).ammo.sx;
    expect([at(0), at(0.8), at(1.5), at(2), at(2.5)]).toEqual([0, 1, 1, 0, 0]);
    expect(poseOf(aldric, { ...rest, view: 'side', stage: 1 }).ammo.sx).toBe(0);
  });
  it('Kage puts the blade away and holds a throwing star while aiming it', () => {
    for (const view of views) {
      const aiming = poseOf(RIGS.kage!, { ...rest, view, raise: 1, ready: 'flick' });
      expect([aiming.ammo.sx > 0, aiming.weapon.sx]).toEqual([true, 0]);
      const thrown = poseOf(RIGS.kage!, { ...rest, view, raise: 1, ready: 'flick', clip: 'flick', clipT: 0.2 });
      expect([thrown.ammo.sx, thrown.weapon.sx]).toEqual([0, 0]);
      const other = poseOf(RIGS.kage!, { ...rest, view, raise: 1, ready: 'cleave' });
      expect([other.ammo.sx, other.weapon.sx]).toEqual([0, 1]);
    }
  });
  it('a servant leans back, throws itself into the blow and sways while walking', () => {
    expect(servantLean(0, 0)).toBe(0);
    expect(servantLean(1, 0)).toBeGreaterThan(0);
    expect([servantLean(1, -1) < 0, servantLean(1, 1) > 0.3]).toEqual([true, true]);
  });
  it('knows how long a dash or leap flies', () => {
    const from = { x: 0, y: 0 };
    expect(travelTime({ kind: 'dash', from, durationMs: 250 })).toBe(250);
    expect(travelTime({ kind: 'leapToTarget', from, to: { x: 280, y: 0 }, speed: 1400 })).toBeCloseTo(200);
    expect(travelTime({ kind: 'cone', from, durationMs: 250 })).toBe(0);
  });
  it('Thiết Ngưu charges head first with his fists behind him', () => {
    const r = RIGS.thietnguu!;
    for (const view of views) {
      const idle = poseOf(r, { ...rest, view });
      const run = poseOf(r, { ...rest, view, clip: 'ram', clipT: 0.5, clipHit: 0.65 });
      expect(run.head.y, view).toBeGreaterThan(idle.head.y);
      if (view === 'side') expect([run.armL.rot > 0, run.armR.rot > 0, run.body.rot > 0]).toEqual([true, true, true]);
    }
  });
  it('Ragna drives the spear forward along the aim', () => {
    for (const view of views) {
      const along = (stage: number) => {
        const w = poseOf(RIGS.ragna!, { ...rest, view, stage }).weapon;
        return w.x * Math.cos(aim[view]) + w.y * Math.sin(aim[view]);
      };
      expect(along(2) - along(1), view).toBeGreaterThan(12);
    }
  });
  it('Ragna is without her spear from the throw until she reaches it', () => {
    const at = (clip: 'hurl' | 'fetch', clipT: number) => poseOf(RIGS.ragna!, { ...rest, clip, clipT, clipHit: 0.7 }).weapon.sx;
    expect([at('hurl', 0), at('hurl', 0.9), at('fetch', 0.5), at('fetch', 0.8)]).toEqual([0, 0, 0, 1]);
  });
  it('a whirl is whole turns, so the figure ends as it started', () => {
    expect([spinAt('spin', 0), spinAt('thrust', 0.5)]).toEqual([0, 0]);
    expect(Math.cos(spinAt('spin', 1))).toBeCloseTo(1);
  });
  it('Rex and Lumen keep the gun on the enemy during a channel and its shot', () => {
    for (const id of ['rex', 'lumen']) for (const view of views) for (const clip of [null, 'shoot'] as const) {
      const p = poseOf(RIGS[id]!, { ...rest, view, raise: 1, ready: 'shoot', clip, clipT: 0.95 });
      expect(p.weapon.rot, `${id} ${view}`).toBeCloseTo(aim[view]);
    }
  });
  it('Rex holds a grenade while aiming it, Ion a trap', () => {
    for (const view of views) {
      expect(poseOf(RIGS.rex!, { ...rest, view, raise: 1, ready: 'toss' }).ammo.sx).toBeGreaterThan(0);
      expect(poseOf(RIGS.rex!, { ...rest, view, raise: 1, ready: 'toss', clip: 'toss', clipT: 0.1 }).ammo.sx).toBe(0);
      expect(poseOf(RIGS.ion!, { ...rest, view, raise: 1, ready: 'flick' }).ammo.sx).toBeGreaterThan(0);
    }
  });
  it('returns to rest after every skill clip', () => {
    for (const [id, r] of Object.entries(RIGS)) if (id !== 'gorrum') for (const view of views) for (const clip of r.clips) {
      const end = poseOf(r, { ...rest, view, clip, clipT: 1 });
      const idle = poseOf(r, { ...rest, view });
      for (const part of ['weapon', 'body', 'head', 'armL', 'armR', 'footL', 'footR'] as const) {
        for (const k of ['x', 'y', 'rot', 'sy'] as const) expect(end[part][k], `${clip} ${view} ${part}.${k}`).toBeCloseTo(idle[part][k]);
      }
    }
  });
});
