/*
 * T5.1 / T6.1 room integration: `fillBots` / `bots` options add server-side bot heroes (HeroState.isBot),
 * real players replace bots in a full room, minions are synced in MatchState.units (kind 'minion').
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ColyseusTestServer } from '@colyseus/testing';
import { HEROES, MAX_PLAYERS, ROOM_MATCH, TEAM_SIZE } from '@rift/shared';
import { createGameServer } from '../src/app';
import { heroIdOf, type MatchRoom } from '../src/rooms/MatchRoom';

describe('MatchRoom bots and minions', () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    const server = createGameServer();
    await server.listen(2572);
    colyseus = new ColyseusTestServer(server);
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });

  const counts = (room: MatchRoom) => {
    const heroes = [...room.state.heroes.values()];
    return {
      total: heroes.length,
      bots: heroes.filter((h) => h.isBot).length,
      blue: heroes.filter((h) => h.team === 'blue').length,
      red: heroes.filter((h) => h.team === 'red').length,
    };
  };

  it('fillBots keeps the teams full; players take bot seats; leaving players are replaced', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { seed: 4, fillBots: true });
    const a = await colyseus.connectTo(room, { name: 'A', team: 'red' });
    a.onMessage('*', () => {});
    await room.waitForNextPatch();
    expect(counts(room)).toEqual({ total: MAX_PLAYERS, bots: MAX_PLAYERS - 1, blue: TEAM_SIZE, red: TEAM_SIZE });
    expect(room.state.heroes.get(heroIdOf(a.sessionId))!.team).toBe('red');
    const bot = [...room.state.heroes.values()].find((h) => h.isBot)!;
    expect(bot.name).toBe(HEROES[bot.heroId]?.name);
    expect(bot.heroId).not.toBe('');
    expect(room.world.bots.size).toBe(MAX_PLAYERS - 1);

    const b = await colyseus.connectTo(room, { name: 'B', team: 'red' });
    b.onMessage('*', () => {});
    await room.waitForNextPatch();
    expect(counts(room)).toEqual({ total: MAX_PLAYERS, bots: MAX_PLAYERS - 2, blue: TEAM_SIZE, red: TEAM_SIZE });
    expect(room.state.heroes.get(heroIdOf(b.sessionId))!.team).toBe('red');

    await b.leave();
    for (let i = 0; i < 3; i++) await room.waitForNextPatch();
    expect(counts(room)).toEqual({ total: MAX_PLAYERS, bots: MAX_PLAYERS - 1, blue: TEAM_SIZE, red: TEAM_SIZE });
  });

  it('bots: N adds N bots; a later join can ask an existing room for bots; bots play through the sim', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { seed: 5 });
    const a = await colyseus.connectTo(room, { name: 'A' });
    a.onMessage('*', () => {});
    await room.waitForNextPatch();
    expect(counts(room).bots).toBe(0);
    const b = await colyseus.connectTo(room, { name: 'B', bots: 2 });
    b.onMessage('*', () => {});
    await room.waitForNextPatch();
    expect(counts(room)).toMatchObject({ total: 4, bots: 2, blue: 2, red: 2 });

    // fast-forward to the first wave: minions show up in units, bots level their skills
    const w = room.world;
    while (w.waveCount === 0) w.step();
    w.drainEvents();
    for (let i = 0; i < 2; i++) await room.waitForNextTimestep();
    const minions = [...room.state.units.values()].filter((u) => u.kind === 'minion');
    expect(minions.length).toBeGreaterThan(0);
    expect(new Set(minions.map((m) => m.defId))).toEqual(new Set(['melee', 'ranged']));
    for (const id of w.bots.keys()) expect(w.heroes.get(id)!.skillRanks.reduce((s, r) => s + r, 0)).toBeGreaterThan(0);
    await a.leave();
    await b.leave();
  });
});
