import { describe, expect, it } from 'vitest';
import { JUNGLE_XP_RANGE } from '../constants';
import { JUNGLE_CAMPS } from './index';

describe('JUNGLE_CAMPS', () => {
  it('has the 4 keys the map uses, key = id = kind', () => {
    expect(Object.keys(JUNGLE_CAMPS).sort()).toEqual(['blueBuff', 'boss', 'normal', 'redBuff']);
    for (const [k, c] of Object.entries(JUNGLE_CAMPS)) {
      expect(c.id).toBe(k);
      expect(c.kind).toBe(k);
      expect(c.monsters.length).toBeGreaterThan(0);
    }
  });
  it('camp XP is within range for non-boss camps', () => {
    for (const k of ['normal', 'redBuff', 'blueBuff']) {
      const xp = JUNGLE_CAMPS[k]!.monsters.reduce((s, m) => s + m.xp, 0);
      expect(xp).toBeGreaterThanOrEqual(JUNGLE_XP_RANGE.min);
      expect(xp).toBeLessThanOrEqual(JUNGLE_XP_RANGE.max);
    }
  });
  it('rewards have the right type', () => {
    expect(JUNGLE_CAMPS.normal!.reward).toBeUndefined();
    expect(JUNGLE_CAMPS.redBuff!.reward).toMatchObject({ type: 'buff', buffId: 'red' });
    expect(JUNGLE_CAMPS.blueBuff!.reward).toMatchObject({ type: 'buff', buffId: 'blue' });
    expect(JUNGLE_CAMPS.boss!.reward?.type).toBe('herald');
  });
});
