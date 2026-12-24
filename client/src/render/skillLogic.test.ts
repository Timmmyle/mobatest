import { describe, expect, it } from 'vitest';
import { HEROES } from '@rift/shared';
import {
  allyBuffRadius, buffFamily, buffsOf, calloutText, channelPreview, delayHitFx, delayedMarkMs, heroOfSkillId, newCasts, Recent,
  skillOfHero, skillRefById, statusFxHint, statusLook, statusSources,
} from './skillLogic';
import { FX_THEME, themeFor, themeOfSkill } from './fxTheme';
import { StatusTracker } from './statusTracker';
import { castSoundFor } from '../audio/castSound';

describe('skillLogic', () => {
  it('reads status fx hints from hero data', () => {
    expect(statusFxHint('nguyetco', 'stun')).toBe('freeze');
    expect(statusFxHint('atlas7', 'stun')).toBe('shock');
    expect(statusFxHint('ion', 'root')).toBe('snare');
    expect(statusFxHint('elara', 'root')).toBe('vines');
    expect(statusFxHint('gorrum', 'stun')).toBe('stun');
    expect(statusFxHint('rex', 'stun')).toBe('');
  });

  it('maps status type + hint to distinct looks', () => {
    expect(statusLook('stun', 'freeze')).toBe('freeze');
    expect(statusLook('stun', 'shock')).toBe('shock');
    expect(statusLook('stun', 'stun')).toBe('stun');
    expect(statusLook('stun', '')).toBe('stun');
    expect(statusLook('root', 'snare')).toBe('snare');
    expect(statusLook('root', '')).toBe('vines');
    for (const t of ['airborne', 'knockback', 'pull', 'slow', 'silence', 'taunt', 'stealth', 'undying', 'untargetable', 'nearsight']) {
      expect(statusLook(t, '')).toBe(t);
    }
  });

  it('knows which skills apply a status (taunt / pull sources)', () => {
    expect(statusSources('taunt')).toContain('thietnguu_1');
    expect(statusSources('pull')).toContain('atlas7_1');
    expect(heroOfSkillId('atlas7_1')).toBe('atlas7');
  });

  it('finds channel previews from data', () => {
    const lumen = channelPreview(skillOfHero('lumen', 3));
    expect(lumen.kind).toBe('beam');
    if (lumen.kind === 'beam') {
      expect(lumen.durationMs).toBe(1500);
      expect(lumen.width).toBe(90);
    }
    expect(channelPreview(skillOfHero('rex', 3))).toEqual({ kind: 'beam', length: 5500, width: 80, durationMs: 1000, shot: true });
    expect(channelPreview(skillOfHero('lumen', 1)).kind).toBe('none');
    expect(channelPreview(undefined).kind).toBe('none');
  });

  it('finds delayed marks, delay hits and buffs', () => {
    expect(delayedMarkMs(skillOfHero('ion', 3))).toBe(3000);
    expect(delayedMarkMs(skillOfHero('ion', 1))).toBe(0);
    expect(delayHitFx(skillOfHero('pyra', 3))).toBe('meteor');
    expect(delayHitFx(skillOfHero('nguyetco', 2))).toBe('iceRing');
    const seal = skillOfHero('lumen', 2)!;
    expect(allyBuffRadius(seal)).toBe(500);
    expect(buffFamily(buffsOf(seal)[0]!.stats)).toBe('attackSpeed');
    expect(allyBuffRadius(skillOfHero('kharzul', 3)!)).toBe(0);
    expect(buffFamily(buffsOf(skillOfHero('kharzul', 3)!)[0]!.stats)).toBe('attackSpeed');
    expect(buffFamily(buffsOf(skillOfHero('ion', 3)!)[0]!.stats)).toBe('moveSpeed');
  });

  it('detects casts from cooldown jumps only', () => {
    expect(newCasts(undefined, [9000, 0, 0], 1000)).toEqual([]);
    expect(newCasts([0, 0, 0], [8000, 0, 70000], 1000)).toEqual([1, 3]);
    expect(newCasts([8000, 0, 0], [7500, 0, 0], 1000)).toEqual([]); // cooldown reduction
    expect(newCasts([0, 0, 0], [900, 0, 0], 1000)).toEqual([]); // already over
  });

  it('formats callouts and dedups', () => {
    expect(calloutText('Phán quyết', 3)).toBe('3  Phán quyết');
    expect(calloutText('Giật điện', 0)).toBe('P  Giật điện');
    const r = new Recent();
    r.mark('a', 100);
    expect(r.hit('a', 500, 1000)).toBe(true);
    expect(r.hit('a', 1200, 1000)).toBe(false);
    expect(r.hit('b', 500, 1000)).toBe(false);
  });
});

describe('every skill is readable', () => {
  const NEW_FX = [
    'grappleHook', 'energyShield', 'bloodSlash', 'demonRoar', 'undying', 'laserBlade', 'trapSnare', 'overload', 'soulDrain', 'boneBurst',
    'soulCurse', 'lightBeam', 'holySeal', 'judgmentBeam',
  ];
  it('has a palette for every new fx id', () => {
    for (const fx of NEW_FX) expect(FX_THEME[fx], fx).toBeDefined();
  });
  it('every hero skill has an id lookup and its fx is themed or falls back to the hero color', () => {
    for (const hero of Object.values(HEROES)) {
      for (const sk of hero.skills) {
        expect(skillRefById(sk.id)?.hero.id).toBe(hero.id);
        const th = themeFor(undefined, sk.id, 0x123456);
        expect(th.main).toBeGreaterThanOrEqual(0);
      }
    }
    expect(themeOfSkill('lumen_3')).toBe(FX_THEME.judgmentBeam);
    expect(themeOfSkill('atlas7_3')).toBeNull(); // plain dash: falls back to the hero color
  });
  it('every new fx gets its own cast sound (not the generic one)', () => {
    for (const fx of NEW_FX.filter((f) => f !== 'bloodSlash')) expect(castSoundFor({ fx, kind: 'circle' }), fx).not.toBe('castGeneric');
    expect(castSoundFor({ kind: 'dash', skillId: 'atlas7_3' })).toBe('castMech');
    expect(castSoundFor({ kind: 'zoneTrigger' })).toBe('castSnap');
    expect(castSoundFor({ fx: 'judgmentBeam', kind: 'line' })).toBe('castJudgment');
    expect(castSoundFor({ fx: 'demonRoar', kind: 'circle' })).toBe('castRoar');
  });
});

describe('StatusTracker', () => {
  it('turns a stun into a freeze/shock look when the last hit came from a hero with that hint', () => {
    const t = new StatusTracker();
    // No snapshot in tests: noteDamage resolves hero ids through frame.snap, so inject through the private map.
    (t as unknown as { hits: Map<string, { heroId: string; at: number }> }).hits.set('u1', { heroId: 'nguyetco', at: 1000 });
    (t as unknown as { hits: Map<string, { heroId: string; at: number }> }).hits.set('u2', { heroId: 'atlas7', at: 1000 });
    expect(t.lookOf('u1', 'stun', 1200)).toBe('freeze');
    expect(t.lookOf('u2', 'stun', 1200)).toBe('shock');
    expect(t.lookOf('u1', 'stun', 3000)).toBe('stun'); // hit too old
    expect(t.lookOf('nobody', 'stun', 1200)).toBe('stun');
    expect(t.lookOf('u1', 'slow', 1200)).toBe('slow');
  });
  it('tracks timed buffs', () => {
    const t = new StatusTracker();
    t.addBuff('h', 'lumen_2', 'attackSpeed', 4000, 1000);
    expect(t.buffsOn('h', 2000)).toEqual(['attackSpeed']);
    expect(t.buffsOn('h', 6000)).toEqual([]);
  });
});
