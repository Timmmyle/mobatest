/*
 * Custom room ("Chơi cùng bạn"): `lobby: true` makes a private room with a short code, waiting in
 * phase 'lobby' until its host starts; the host adds / removes bots, players switch teams.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ColyseusTestServer } from '@colyseus/testing';
import { matchMaker } from '@colyseus/core';
import { C2S, MAX_PLAYERS, ROOM_MATCH, TEAM_SIZE } from '@rift/shared';
import { createGameServer } from '../src/app';
import { heroIdOf, roomCode, type MatchRoom } from '../src/rooms/MatchRoom';

describe('MatchRoom custom room lobby', () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    const server = createGameServer();
    await server.listen(2576);
    colyseus = new ColyseusTestServer(server);
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });

  const settle = async (room: MatchRoom, n = 3) => {
    for (let i = 0; i < n; i++) await room.waitForNextPatch();
  };
  const heroes = (room: MatchRoom) => [...room.state.heroes.values()];

  it('room codes are 5 unambiguous upper-case characters', () => {
    for (let i = 0; i < 50; i++) expect(roomCode()).toMatch(/^[A-HJKMNP-Z2-9]{5}$/);
  });

  it('waits in the lobby; host adds / removes bots, players switch teams; start fills both teams and runs', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { lobby: true, mapId: 'test', seed: 7 });
    expect(room.roomId).toMatch(/^[A-Z2-9]{5}$/);
    expect(room.state.phase).toBe('lobby');

    const host = await colyseus.connectTo(room, { name: 'Host', team: 'blue' });
    host.onMessage('*', () => {});
    await settle(room);
    expect(room.state.hostId).toBe(host.sessionId);
    expect(room.state.tick).toBe(0); // nothing moves before the start

    // public matchmaking never finds the custom room
    const listed = await matchMaker.query({ name: ROOM_MATCH, private: false });
    expect(listed.some((r) => r.roomId === room.roomId)).toBe(false);

    // the friend joins by code
    const friend = await colyseus.sdk.joinById(room.roomId, { name: 'Friend', team: 'blue' });
    friend.onMessage('*', () => {});
    await settle(room);
    expect(heroes(room).filter((h) => !h.isBot)).toHaveLength(2);

    // only the host may add bots
    friend.send(C2S.lobbyAddBot, { team: 'red' });
    await settle(room);
    expect(heroes(room).filter((h) => h.isBot)).toHaveLength(0);

    // 2 red bots, and fill blue (2 players) up with bots
    host.send(C2S.lobbyAddBot, { team: 'red' });
    host.send(C2S.lobbyAddBot, { team: 'red' });
    for (let i = 2; i < TEAM_SIZE; i++) host.send(C2S.lobbyAddBot, { team: 'blue' });
    await settle(room);
    expect(heroes(room).filter((h) => h.isBot && h.team === 'red')).toHaveLength(2);
    expect(heroes(room).filter((h) => h.team === 'blue')).toHaveLength(TEAM_SIZE);

    // a full team refuses one more bot
    host.send(C2S.lobbyAddBot, { team: 'blue' });
    host.send(C2S.lobbyRemoveBot, { team: 'red' });
    await settle(room);
    expect(heroes(room).filter((h) => h.team === 'blue')).toHaveLength(TEAM_SIZE);
    expect(heroes(room).filter((h) => h.isBot && h.team === 'red')).toHaveLength(1);

    // the friend moves to red
    friend.send(C2S.lobbySetTeam, { team: 'red' });
    await settle(room);
    expect(room.state.heroes.get(heroIdOf(friend.sessionId))!.team).toBe('red');
    expect(room.world.heroes.get(heroIdOf(friend.sessionId))!.team).toBe('red');
    expect(room.state.tick).toBe(0);

    // the host starts with fill: 3v3 and the sim runs
    host.send(C2S.lobbyStart, { fillBots: true });
    await settle(room, 4);
    expect(room.state.phase).toBe('playing');
    expect(heroes(room)).toHaveLength(MAX_PLAYERS);
    expect(heroes(room).filter((h) => h.team === 'blue')).toHaveLength(TEAM_SIZE);
    expect(room.state.tick).toBeGreaterThan(0);

    // lobby commands are ignored once playing
    host.send(C2S.lobbyRemoveBot, { team: 'red' });
    await settle(room);
    expect(heroes(room)).toHaveLength(MAX_PLAYERS);

    // a late friend still gets in by code and takes a bot's seat
    const late = await colyseus.sdk.joinById(room.roomId, { name: 'Late' });
    late.onMessage('*', () => {});
    await settle(room);
    expect(heroes(room)).toHaveLength(MAX_PLAYERS);
    expect(heroes(room).filter((h) => !h.isBot)).toHaveLength(3);

    await late.leave();
    await friend.leave();
    await host.leave();
  });

  it('start without fill keeps only the chosen bots; the host passes on when the host leaves', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { lobby: true, mapId: 'test', seed: 8 });
    const host = await colyseus.connectTo(room, { name: 'Host' });
    host.onMessage('*', () => {});
    const other = await colyseus.connectTo(room, { name: 'Other' });
    other.onMessage('*', () => {});
    await settle(room);
    expect(room.state.hostId).toBe(host.sessionId);

    await host.leave();
    await settle(room);
    expect(room.state.hostId).toBe(other.sessionId);
    expect(heroes(room)).toHaveLength(1); // the leaver's seat is freed, not given to a bot

    other.send(C2S.lobbyAddBot, { team: 'red' });
    other.send(C2S.lobbyStart, { fillBots: false });
    await settle(room, 4);
    expect(room.state.phase).toBe('playing');
    expect(heroes(room)).toHaveLength(2);
    await other.leave();
  });

  const noTwins = (room: MatchRoom) => {
    for (const team of ['blue', 'red']) {
      const ids = heroes(room).filter((h) => h.team === team).map((h) => h.heroId);
      expect(new Set(ids).size, `${team}: ${ids.join(', ')}`).toBe(ids.length);
    }
  };
  const heroOf = (room: MatchRoom, c: { sessionId: string }) => room.state.heroes.get(heroIdOf(c.sessionId))!;

  it('no hero twice in a team: a bot on the same hero gives way, also when switching teams', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { lobby: true, mapId: 'test', seed: 9 });
    const host = await colyseus.connectTo(room, { name: 'Host', team: 'blue', heroId: 'rex' });
    host.onMessage('*', () => {});
    for (let i = 0; i < TEAM_SIZE; i++) host.send(C2S.lobbyAddBot, { team: 'red' });
    for (let i = 0; i < TEAM_SIZE - 2; i++) host.send(C2S.lobbyAddBot, { team: 'blue' });
    await settle(room);

    // the friend picks a hero that a red bot already plays, then switches to the full red team
    const taken = heroes(room).find((h) => h.team === 'red')!.heroId;
    const friend = await colyseus.sdk.joinById(room.roomId, { name: 'Friend', heroId: taken });
    friend.onMessage('*', () => {});
    await settle(room);
    noTwins(room);
    friend.send(C2S.lobbySetTeam, { team: 'red' });
    await settle(room);
    expect(heroOf(room, friend).team).toBe('red');
    expect(heroOf(room, friend).heroId).toBe(taken);
    expect(heroes(room)).toHaveLength(MAX_PLAYERS);
    expect(heroes(room).filter((h) => h.team === 'red')).toHaveLength(TEAM_SIZE);
    noTwins(room);

    // full room: a third player on the same hero goes to the other team and keeps it
    const third = await colyseus.sdk.joinById(room.roomId, { name: 'Third', heroId: taken });
    third.onMessage('*', () => {});
    await settle(room);
    expect(heroOf(room, third)).toMatchObject({ team: 'blue', heroId: taken });
    // ... and cannot switch next to the friend
    third.send(C2S.lobbySetTeam, { team: 'red' });
    await settle(room);
    expect(heroOf(room, third).team).toBe('blue');

    // both teams have a player on it: the fourth gets another hero
    const fourth = await colyseus.sdk.joinById(room.roomId, { name: 'Fourth', heroId: taken });
    fourth.onMessage('*', () => {});
    await settle(room);
    expect(heroOf(room, fourth).heroId).not.toBe(taken);
    expect(heroes(room)).toHaveLength(MAX_PLAYERS);
    noTwins(room);
    for (const c of [fourth, third, friend, host]) await c.leave();
  });
});
