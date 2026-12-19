import { describe, expect, it } from 'vitest';
import { bannerFor } from './announce';

describe('bannerFor', () => {
  it('announces the herald for both sides', () => {
    expect(bannerFor({ kind: 'heraldSpawned', team: 'blue' }, 'blue', () => '')?.text).toMatch(/phe ta/);
    expect(bannerFor({ kind: 'heraldSpawned', team: 'red' }, 'blue', () => '')?.text).toMatch(/địch/);
  });
});
