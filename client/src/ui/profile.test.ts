import { describe, expect, it } from 'vitest';
import { DEFAULT_NAME, NAME_MAX, parseProfile, sanitizeName } from './profile';

describe('profile', () => {
  it('sanitizes names', () => {
    expect(sanitizeName('   ')).toBe(DEFAULT_NAME);
    expect(sanitizeName('  An   Nguyễn ')).toBe('An Nguyễn');
    expect(sanitizeName('x'.repeat(40))).toHaveLength(NAME_MAX);
  });
  it('parses stored profile defensively', () => {
    expect(parseProfile(null)).toEqual({ name: DEFAULT_NAME, heroId: '', team: 'auto' });
    expect(parseProfile('{bad')).toEqual({ name: DEFAULT_NAME, heroId: '', team: 'auto' });
    expect(parseProfile('{"name":"Kim","heroId":"pyra","team":"red"}')).toEqual({ name: 'Kim', heroId: 'pyra', team: 'red' });
    expect(parseProfile('{"team":"green"}').team).toBe('auto');
  });
});
