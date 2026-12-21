import { describe, expect, it } from 'vitest';
import { HEROES } from '@rift/shared';
import { HERO_ART, heroCards, skillStripUrl, stripFrameAt } from './heroArt';

describe('heroCards', () => {
  const cards = heroCards();
  it('has one card per hero with passive and 3 skills', () => {
    expect(cards).toHaveLength(Object.keys(HEROES).length);
    for (const c of cards) {
      expect(c.name).toBeTruthy();
      expect(c.passive.name).toBeTruthy();
      expect(c.skills.map((s) => s.slot)).toEqual([1, 2, 3]);
      expect(c.skills[2]!.isUltimate).toBe(true);
      for (const s of c.skills) expect(s.meta).toMatch(/^Hồi chiêu [\d./ ]+ giây · /);
    }
  });
  it('is sorted by role, tanks first', () => {
    expect(cards[0]!.role).toBe('Đỡ đòn');
    expect(cards[cards.length - 1]!.role).toBe('Xạ thủ');
  });
  it('builds art urls from the hero id', () => {
    expect(skillStripUrl('pyra', 2)).toBe('/heroes/pyra/skill2.jpg');
  });
});

describe('stripFrameAt', () => {
  it('plays frames in order, holds the last one, then loops', () => {
    expect(stripFrameAt(0)).toBe(0);
    expect(stripFrameAt(HERO_ART.frameMs * 3 + 1)).toBe(3);
    const end = HERO_ART.frames * HERO_ART.frameMs;
    expect(stripFrameAt(end + HERO_ART.holdMs / 2)).toBe(HERO_ART.frames - 1);
    expect(stripFrameAt(end + HERO_ART.holdMs)).toBe(0);
  });
});
