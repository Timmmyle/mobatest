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
    expect(castSoundFor({ fx: 'goldenBell', kind: 'circle' })).toBe('castBell');
    expect(castSoundFor({ fx: 'lionRoar', kind: 'circle' })).toBe('castRoar');
    expect(castSoundFor({ fx: 'iceArrow', kind: 'projectile' })).toBe('castIce');
    expect(castSoundFor({ fx: 'blizzard', kind: 'zone' })).toBe('castIce');
    expect(castSoundFor({ fx: 'sonicBullet', kind: 'projectile' })).toBe('castBoom');
    expect(castSoundFor({ fx: 'machineGun', kind: 'projectile' })).toBe('castGun');
    expect(castSoundFor({ fx: 'grenade', kind: 'circle' })).toBe('castBoom');
    expect(castSoundFor({ fx: 'grenade', kind: 'projectile' })).toBe('castDash');
    expect(castSoundFor({ fx: 'spearSpin', kind: 'circle' })).toBe('castSlash');
    expect(castSoundFor({ fx: 'shadowClaw', kind: 'cone' })).toBe('castSlash');
    expect(castSoundFor({ kind: 'dash' })).toBe('castDash');
    expect(castSoundFor({ kind: 'self' })).toBe('castGeneric');
  });
});
