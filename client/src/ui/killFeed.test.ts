import { describe, expect, it } from 'vitest';
import { killNotice, multiKillTitle, noticeMs } from './killFeed';

const nameOf = (id: string | undefined) => (id === 'a' ? { label: 'An', team: 'blue' as const } : { label: 'Bo', team: 'red' as const });
const death = { unitId: 'b', unitKind: 'hero' as const, killerId: 'a', assistIds: [] };

describe('kill notices', () => {
  it('names both heroes with their teams', () => {
    expect(killNotice(death, nameOf)).toEqual({ killer: 'An', killerTeam: 'blue', victim: 'Bo', victimTeam: 'red', title: '' });
  });
  it('titles multi kills, before first blood', () => {
    expect([1, 2, 3, 4, 5, 6].map(multiKillTitle)).toEqual(['', 'DOUBLE KILL!', 'TRIPLE KILL!', 'QUADRA KILL!', 'PENTA KILL!', 'PENTA KILL!']);
    expect(killNotice({ ...death, multiKill: 1, firstBlood: true }, nameOf).title).toBe('MÁU ĐẦU TIÊN!');
    expect(killNotice({ ...death, multiKill: 2 }, nameOf).title).toBe('DOUBLE KILL!');
  });
  it('goes faster when more kills wait', () => {
    expect(noticeMs(3, true)).toBeLessThan(noticeMs(1, true));
    expect(noticeMs(1, true)).toBeLessThan(noticeMs(0, true));
  });
});
