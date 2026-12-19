import { describe, expect, it } from 'vitest';
import { castSoundFor } from './castSound';

describe('castSoundFor', () => {
  it('maps by fx first, then by action kind', () => {
    expect(castSoundFor({ fx: 'fireball', kind: 'projectile' })).toBe('castFire');
    expect(castSoundFor({ fx: 'meteor', kind: 'zone' })).toBe('castFire');
    expect(castSoundFor({ fx: 'arrowRain', kind: 'zone' })).toBe('castArrow');
    expect(castSoundFor({ fx: 'slash', kind: 'cone' })).toBe('castSlash');
    expect(castSoundFor({ fx: 'earthquake', kind: 'circle' })).toBe('castQuake');
    expect(castSoundFor({ fx: 'rockThrow', kind: 'projectile' })).toBe('castRock');
    expect(castSoundFor({ fx: 'stoneSkin', kind: 'self' })).toBe('castRock');
    expect(castSoundFor({ fx: 'smoke', kind: 'self' })).toBe('castSmoke');
    expect(castSoundFor({ fx: 'dart', kind: 'projectile' })).toBe('castArrow');
    expect(castSoundFor({ fx: 'assassinate', kind: 'target' })).toBe('castSlash');
    expect(castSoundFor({ kind: 'dash' })).toBe('castDash');
    expect(castSoundFor({ kind: 'self' })).toBe('castGeneric');
  });
});
