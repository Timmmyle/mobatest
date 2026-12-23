import { describe, expect, it } from 'vitest';
import type { RosterEntry } from '../net';
import { displayName, formatKda, kdaScore, matchRanks, nameIndex, rowsKey, scoreRow, splitTeams, topOf } from './scoreboardLogic';

const e = (over: Partial<RosterEntry>): RosterEntry => ({
  id: 'h1', sessionId: 's', name: 'An', team: 'blue', heroId: 'aldric', level: 3, kills: 2, deaths: 1, assists: 4, cs: 25,
  items: ['kiem_han_thach', '', ''], dead: false, respawnAt: 0, isBot: false, connected: true, isLocal: false, visible: true, ...over,
});

describe('scoreboard logic', () => {
  it('formats K/D/A', () => {
    expect(formatKda(e({}))).toBe('2/1/4');
  });
  it('tags bots and disconnected players', () => {
    expect(displayName(e({}))).toBe('An');
    expect(displayName(e({ isBot: true }))).toBe('[BOT] An');
    expect(displayName(e({ connected: false }))).toBe('An (mất kết nối)');
    // A bot playing for a dropped player shows as a bot.
    expect(displayName(e({ isBot: true, connected: false }))).toBe('[BOT] An');
  });
  it('splits teams, equal scores in stable id order', () => {
    const s = splitTeams([e({ id: 'b2', team: 'red' }), e({ id: 'a1' }), e({ id: 'a0', team: 'red' }), e({ id: 'c3' })]);
    expect(s.blue.map((r) => r.id)).toEqual(['a1', 'c3']);
    expect(s.red.map((r) => r.id)).toEqual(['a0', 'b2']);
  });
  it('ranks by kills ×2, assists ×1, deaths −1', () => {
    expect(kdaScore(e({}))).toBe(7);
    const r = [
      e({ id: 'a', kills: 1, deaths: 5, assists: 0 }), e({ id: 'b', kills: 3, deaths: 0, assists: 0 }), e({ id: 'c', kills: 0, deaths: 0, assists: 6 }),
      e({ id: 'd', kills: 0, deaths: 0, assists: 1 }), e({ id: 'x', team: 'red', kills: 9 }),
    ];
    expect(topOf(r, 'blue', 3).map((x) => x.id)).toEqual(['b', 'c', 'd']);
    expect(matchRanks(r).get('x')).toBe(1);
    expect(matchRanks(r).get('a')).toBe(5);
    expect(splitTeams(r).blue.map((x) => x.id)).toEqual(['b', 'c', 'd', 'a']);
  });
  it('builds a name index including hidden enemies', () => {
    const m = nameIndex([e({ id: 'x', name: 'Địch', team: 'red', visible: false })]);
    expect(m.get('x')).toEqual({ name: 'Địch', team: 'red' });
  });
  it('row has gold only when known, and the key changes with stats', () => {
    expect(scoreRow(e({}), undefined).gold).toBe('');
    expect(scoreRow(e({}), 812.7).gold).toBe('812');
    expect(rowsKey([scoreRow(e({}), 1)])).not.toBe(rowsKey([scoreRow(e({ kills: 3 }), 1)]));
  });
});
