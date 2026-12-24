import { describe, expect, it } from 'vitest';
import { diffVisible, hasStoneSkin, projectileFxName, visibleLock } from './fxLogic';

describe('fxLogic', () => {
  it('maps skill ids to projectile fx names, passes others through', () => {
    expect(projectileFxName('gorrum_1')).toBe('rockThrow');
    expect(projectileFxName('kage_1')).toBe('dart');
    expect(projectileFxName('tower')).toBe('tower');
    expect(projectileFxName('nguyetco_1')).toBe('iceArrow');
    expect(projectileFxName('ragna_3')).toBe('javelin');
    expect(projectileFxName('rex_2')).toBe('grenade');
    expect(projectileFxName('rex_3')).toBe('sonicBullet'); // nested in channel.onComplete
  });
  it('stone skin needs shield + active slow', () => {
    const slow = [{ type: 'slow', endsAt: 5000 }];
    expect(hasStoneSkin({ shield: 10, statuses: slow }, 1000)).toBe(true);
    expect(hasStoneSkin({ shield: 0, statuses: slow }, 1000)).toBe(false);
    expect(hasStoneSkin({ shield: 10, statuses: slow }, 6000)).toBe(false);
    expect(hasStoneSkin({ shield: 10, statuses: [] }, 1000)).toBe(false);
  });
  it('diffVisible reports appear/vanish', () => {
    expect(diffVisible(new Set(['a', 'b']), new Set(['b', 'c']))).toEqual({ appeared: ['c'], vanished: ['a'] });
  });
  it('drops the lock on a hero that vanished', () => {
    expect(visibleLock('k', new Set(['k']))).toBe('k');
    expect(visibleLock('k', new Set(['x']))).toBe('');
    expect(visibleLock('', new Set(['x']))).toBe('');
  });
});
