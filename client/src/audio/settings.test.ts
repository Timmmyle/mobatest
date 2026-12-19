import { describe, expect, it } from 'vitest';
import { parseSettings } from './settings';

describe('audio settings', () => {
  it('has defaults and clamps stored values', () => {
    expect(parseSettings(null)).toEqual({ master: 0.8, sfx: 0.8, music: 0.5, muted: false });
    expect(parseSettings('{"master":5,"sfx":-1,"music":0.25,"muted":true}')).toEqual({ master: 1, sfx: 0, music: 0.25, muted: true });
    expect(parseSettings('nope').master).toBe(0.8);
  });
});
