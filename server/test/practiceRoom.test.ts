/* Practice room ("Huấn luyện"): one player, one enemy, free items anywhere, chosen levels. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ColyseusTestServer } from '@colyseus/testing';
import { matchMaker } from '@colyseus/core';
import { C2S, ITEMS, ROOM_MATCH, type PracticeMsg } from '@rift/shared';
import { createGameServer } from '../src/app';
import { heroIdOf, type MatchRoom } from '../src/rooms/MatchRoom';

describe('practice room', () => {
  let colyseus: ColyseusTestServer;
  beforeAll(async () => {
    const server = createGameServer();
    await server.listen(2579);
    colyseus = new ColyseusTestServer(server);
  });
  afterAll(async () => { await colyseus.shutdown(); });

  it('is private, holds one player and one enemy, and obeys the controls', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { practice: true, seed: 7 });
    const client = await colyseus.connectTo(room, { name: 'Me', heroId: 'aldric', team: 'blue', fillBots: true });
    client.onMessage('*', () => {});
    const settle = async (n = 3) => { for (let i = 0; i < n; i++) await room.waitForNextPatch(); };
    const send = (m: PracticeMsg) => client.send(C2S.practice, m);
    await settle();
    expect((await matchMaker.query({ name: ROOM_MATCH, private: false })).some((r) => r.roomId === room.roomId)).toBe(false);
    await expect(colyseus.sdk.joinById(room.roomId, { name: 'Other' })).rejects.toThrow();

    const enemies = () => [...room.state.heroes.values()].filter((h) => h.team === 'red');
    expect(room.state.heroes.size).toBe(2);
    expect(enemies()).toHaveLength(1);
    expect(room.state.practice).toBe(true);
    const me = room.state.heroes.get(heroIdOf(client.sessionId))!;
    expect(Math.hypot(me.x - enemies()[0]!.x, me.y - enemies()[0]!.y)).toBeLessThan(350);

    send({ type: 'level', who: 'me', level: 10 });
    send({ type: 'level', who: 'enemy', level: 6 });
    send({ type: 'enemyHero', heroId: 'pyra' });
    client.send(C2S.buy, { itemId: Object.keys(ITEMS)[0]! });
    await settle();
    expect(me.level).toBe(10);
    expect(me.skillPoints).toBe(10);
    expect(me.items[0]).toBe(Object.keys(ITEMS)[0]);
    expect(enemies().map((h) => [h.heroId, h.level])).toEqual([['pyra', 6]]);
    expect(room.state.heroes.size).toBe(2);

    // bad requests change nothing
    for (const bad of [null, 5, { type: 'level', who: 'me', level: 11 }, { type: 'level', who: 'me', level: '3' }, { type: 'enemyHero', heroId: 'nobody' }]) {
      client.send(C2S.practice, bad);
    }
    send({ type: 'fight', on: true });
    send({ type: 'minions', on: true });
    await settle();
    expect(me.level).toBe(10);
    expect(room.state.practiceFight && room.state.practiceMinions).toBe(true);
    await client.leave();
  });

  it('other rooms ignore the practice messages', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { mapId: 'test', seed: 7 });
    const client = await colyseus.connectTo(room, { name: 'Me', heroId: 'aldric' });
    client.onMessage('*', () => {});
    client.send(C2S.practice, { type: 'level', who: 'me', level: 10 });
    for (let i = 0; i < 3; i++) await room.waitForNextPatch();
    expect(room.state.heroes.get(heroIdOf(client.sessionId))!.level).toBe(1);
    expect(room.state.practice).toBe(false);
    await client.leave();
  });
});
