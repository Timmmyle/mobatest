import { describe, expect, it } from 'vitest';
import { parseDevJoin, shouldShowLanding, shouldSkipMenu } from './launch';

describe('shouldShowLanding', () => {
  it('shows the landing page for a plain URL', () => {
    expect(shouldShowLanding('')).toBe(true);
    expect(shouldShowLanding('?utm_source=fb')).toBe(true);
  });
  it('goes straight to the game with ?play or dev/test params', () => {
    for (const q of ['?play', '?play=1', '?menu=0', '?test=1', '?net=fake', '?hero=pyra']) {
      expect(shouldShowLanding(q), q).toBe(false);
    }
  });
});

describe('shouldSkipMenu', () => {
  it('shows the menu for a plain URL', () => {
    expect(shouldSkipMenu('')).toBe(false);
    expect(shouldSkipMenu('?foo=1')).toBe(false);
  });
  it('skips for dev/test params', () => {
    for (const q of ['?hero=pyra', '?class=tank', '?test=1', '?net=fake', '?bots', '?bots=3', '?menu=0']) {
      expect(shouldSkipMenu(q), q).toBe(true);
    }
  });
  it('net=real does not skip, menu=1 does not skip', () => {
    expect(shouldSkipMenu('?net=real')).toBe(false);
    expect(shouldSkipMenu('?menu=1')).toBe(false);
  });
});

describe('parseDevJoin', () => {
  it('reads ?team=blue|red and ignores other values', () => {
    expect(parseDevJoin('?team=red', () => true).team).toBe('red');
    expect(parseDevJoin('?team=blue', () => true).team).toBe('blue');
    expect(parseDevJoin('?team=green', () => true).team).toBeUndefined();
  });
  const known = (id: string): boolean => id === 'pyra';
  it('parses hero, class, fake', () => {
    expect(parseDevJoin('?hero=pyra&class=mage&net=fake', known)).toEqual({ fake: true, heroId: 'pyra', devClass: 'mage' });
  });
  it('ignores unknown hero/class', () => {
    expect(parseDevJoin('?hero=zzz&class=bard', known)).toEqual({ fake: false });
  });
  it('parses bots variants', () => {
    expect(parseDevJoin('?bots', known).bots).toEqual({ fillBots: true });
    expect(parseDevJoin('?bots=fill', known).bots).toEqual({ fillBots: true });
    expect(parseDevJoin('?bots=1', known).bots).toEqual({ fillBots: true });
    expect(parseDevJoin('?bots=4', known).bots).toEqual({ bots: 4 });
    expect(parseDevJoin('?bots=x', known).bots).toBeUndefined();
  });
});
