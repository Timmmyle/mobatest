/*
 * T3.1: skill fields copied from the schema into the Snapshot views.
 */
import { describe, expect, it } from 'vitest';
import { extractFrame, type StateLike } from './frame';

const list = <T>(items: T[]) => ({ length: items.length, forEach: (cb: (v: T) => void) => items.forEach(cb) });
const map = <T>(items: T[]) => ({ forEach: (cb: (v: T, k: string) => void) => items.forEach((v, i) => cb(v, String(i))) });

describe('extractFrame (T3.1 fields)', () => {
  it('copies heroId / casting / channel, statuses, shield, skill data, zone flags and projectile skillId', () => {
    const state = {
      phase: 'playing',
      timeMs: 1000,
      tick: 20,
      winner: '',
      mapId: 'test',
      heroes: map([
        {
          id: 'h1', kind: 'hero', defId: 'pyra', team: 'blue', x: 1, y: 2, facing: 0, hp: 100, maxHp: 500, shield: 40, dead: false,
          statuses: list([{ type: 'slow', endsAt: 1500 }]), radius: 20, attackingAt: 0,
          sessionId: 's1', name: 'P', level: 4, xp: 0, gold: 500, skillPoints: 2,
          skillRanks: list([1, 1, 1]), cooldownEnds: list([0, 4000, 0]), items: list(['', '', '']),
          kills: 0, deaths: 0, assists: 0, respawnAt: 0, lastInputSeq: 3, connected: true, moveSpeed: 330, attackTargetId: '',
          heroId: 'pyra', castingUntil: 1200, castingSlot: 1, channelUntil: 0,
        },
      ]),
      units: map([]),
      zones: map([{ id: 'z1', ownerId: 'h1', team: 'blue', skillId: 'pyra_2', shape: 'rect', x: 5, y: 6, radius: 0, length: 400, width: 60, angle: 1.57, endsAt: 5000, fx: 'firewall', hidden: false, armed: false }]),
      projectiles: map([{ id: 's9', ownerId: 'h1', team: 'blue', x: 0, y: 0, angle: 0, radius: 30, fx: 'pyra_1', skillId: 'pyra_1' }]),
    } as unknown as StateLike;
    const f = extractFrame(state, 's1');
    const h = f.heroes[0]!;
    expect(h).toMatchObject({ heroId: 'pyra', castingUntil: 1200, castingSlot: 1, channelUntil: 0, shield: 40, skillPoints: 2 });
    expect(h.skillRanks).toEqual([1, 1, 1]);
    expect(h.cooldownEnds).toEqual([0, 4000, 0]);
    expect(h.statuses).toEqual([{ type: 'slow', endsAt: 1500 }]);
    expect(f.zones[0]).toMatchObject({ shape: 'rect', fx: 'firewall', hidden: false, armed: false, angle: 1.57 });
    expect(f.projectiles[0]).toMatchObject({ fx: 'pyra_1', skillId: 'pyra_1' });
  });
});

describe('extractFrame (M4 fields)', () => {
  it('copies invulnerable / targetId / buffs and derives the XP bar numbers', () => {
    const state = {
      phase: 'ended',
      timeMs: 1000,
      tick: 20,
      winner: 'blue',
      mapId: 'rift',
      heroes: map([
        {
          id: 'h1', kind: 'hero', defId: 'pyra', team: 'blue', x: 1, y: 2, facing: 0, hp: 100, maxHp: 500, shield: 0, dead: false,
          statuses: list([]), buffs: list([{ type: 'red', endsAt: 91000 }]), invulnerable: false, targetId: '',
          sessionId: 's1', name: 'P', level: 2, xp: 400, gold: 812, skillPoints: 1,
          skillRanks: list([1, 0, 0]), cooldownEnds: list([0, 0, 0]), items: list(['', '', '']),
          kills: 0, deaths: 0, assists: 0, respawnAt: 0, lastInputSeq: 3, connected: true,
        },
      ]),
      units: map([
        { id: 'red-top-inner', kind: 'tower', defId: 'inner', team: 'red', x: 5, y: 5, facing: 0, hp: 3500, maxHp: 3500, shield: 0, dead: false, statuses: list([]), invulnerable: true, targetId: 'h1', radius: 24 },
        { id: 'm1', kind: 'monster', defId: 'mon', team: 'neutral', x: 5, y: 5, facing: 0, hp: 10, maxHp: 10, shield: 0, dead: false, statuses: list([]) },
      ]),
      zones: map([]),
      projectiles: map([]),
    } as unknown as StateLike;
    const f = extractFrame(state, 's1');
    expect(f.phase).toBe('ended');
    expect(f.winner).toBe('blue');
    expect(f.heroes[0]).toMatchObject({ gold: 812, xp: 400, xpLevelStart: 280, xpLevelEnd: 660, xpToNext: 260 });
    expect(f.heroes[0]!.buffs).toEqual([{ id: 'red', endsAt: 91000 }]);
    expect(f.units[0]).toMatchObject({ kind: 'tower', invulnerable: true, targetId: 'h1' });
    expect(f.units[1]).toMatchObject({ team: 'neutral', invulnerable: false, targetId: '', buffs: [] });
  });

  it('stealth: hides heroes whose position the server withholds, flags visible stealthed heroes', () => {
    const hero = (id: string, team: string, x: number | undefined, stealth: boolean) => ({
      id, kind: 'hero', defId: 'kage', team, x, y: x, facing: x, hp: 100, maxHp: 500, shield: 0, dead: false,
      statuses: list(stealth ? [{ type: 'stealth', endsAt: 3000 }] : []), radius: 20, attackingAt: 0,
      sessionId: id, name: id, level: 1, xp: 0, gold: 0, skillPoints: 0,
      skillRanks: list([0, 0, 0]), cooldownEnds: list([0, 0, 0]), items: list([]),
      kills: 0, deaths: 0, assists: 0, respawnAt: 0, lastInputSeq: 0, connected: true,
    });
    const state = {
      phase: 'playing', timeMs: 1000, tick: 20, winner: '', mapId: 'test',
      heroes: map([hero('me', 'blue', 10, true), hero('enemy', 'red', undefined, true), hero('other', 'red', 30, false)]),
      units: map([]), zones: map([]), projectiles: map([]),
    } as unknown as StateLike;
    const f = extractFrame(state, 'me');
    expect(f.heroes.map((h) => h.id)).toEqual(['me', 'other']);
    expect(f.heroes[0]!.stealthed).toBe(true);
    expect(f.heroes[1]!.stealthed).toBe(false);
  });
});

describe('extractFrame (M5 fog of war: roster)', () => {
  it('roster lists every hero, hidden enemies included (no position), with a visible flag', () => {
    const hero = (id: string, team: string, x: number | undefined) => ({
      id, kind: 'hero', defId: 'pyra', team, x, y: x, facing: x, hp: x === undefined ? undefined : 100, maxHp: 500, shield: 0, dead: false,
      statuses: list([]), radius: 20, attackingAt: 0, heroId: 'pyra', isBot: id === 'bot', cs: 7,
      sessionId: id === 'bot' ? '' : id, name: id, level: 3, xp: 0, gold: 0, skillPoints: 0,
      skillRanks: list([0, 0, 0]), cooldownEnds: list([0, 0, 0]), items: list(['kiem_han_thach', '']),
      kills: 2, deaths: 1, assists: 4, respawnAt: 0, lastInputSeq: 0, connected: id !== 'away',
    });
    const state = {
      phase: 'playing', timeMs: 1000, tick: 20, winner: '', mapId: 'rift',
      heroes: map([hero('me', 'blue', 10), hero('away', 'blue', 20), hero('fogged', 'red', undefined), hero('bot', 'red', 30)]),
      units: map([]), zones: map([]), projectiles: map([]),
    } as unknown as StateLike;
    const f = extractFrame(state, 'me');
    expect(f.heroes.map((h) => h.id)).toEqual(['me', 'away', 'bot']);
    expect(f.roster!.map((r) => [r.id, r.visible])).toEqual([
      ['me', true],
      ['away', true],
      ['fogged', false],
      ['bot', true],
    ]);
    const fogged = f.roster!.find((r) => r.id === 'fogged')!;
    expect(fogged).toMatchObject({ team: 'red', heroId: 'pyra', level: 3, kills: 2, deaths: 1, assists: 4, cs: 7, isLocal: false });
    expect(fogged.items).toEqual(['kiem_han_thach', '']);
    expect(f.roster!.find((r) => r.id === 'away')!.connected).toBe(false);
    expect(f.roster!.find((r) => r.id === 'bot')!.isBot).toBe(true);
    expect(f.roster!.find((r) => r.id === 'me')!.isLocal).toBe(true);
  });
});
