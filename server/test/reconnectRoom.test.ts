/*
 * GAME_DESIGN §7 / T6.1: a dropped player keeps its hero for RECONNECT_HOLD_MS (a bot plays it
 * meanwhile) and gets it back with its reconnection token; after the hold, or on a consented leave,
 * a bot takes the hero over for good (3v3 kept, gold / items / level kept).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ColyseusTestServer } from '@colyseus/testing';
import { C2S, RECONNECT_HOLD_MS, ROOM_MATCH } from '@rift/shared';
import { createGameServer } from '../src/app';
import { MatchRoom, heroIdOf } from '../src/rooms/MatchRoom';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(cond: () => boolean, timeoutMs = 8000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timeout');
    await sleep(25);
  }
}

describe('MatchRoom reconnection (T6.1)', () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    // own port (2567 / 5173: `npm run dev`; 2568–2574: other room tests)
    const server = createGameServer();
    await server.listen(2575);
    colyseus = new ColyseusTestServer(server);
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });
  afterEach(() => {
    MatchRoom.reconnectHoldMs = RECONNECT_HOLD_MS;
  });

  it('a dropped player reconnects within the hold: same hero, team, gold, items; a bot played meanwhile', async () => {
    expect(MatchRoom.reconnectHoldMs).toBe(60_000);
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { seed: 11 });
    const stay = await colyseus.connectTo(room, { name: 'S', team: 'blue' });
    const a = await colyseus.connectTo(room, { name: 'A', team: 'red', heroId: 'pyra' });
    for (const c of [stay, a]) c.onMessage('*', () => {});
    await room.waitForNextPatch();
    const sid = a.sessionId;
    const id = heroIdOf(sid);
    const sim = room.world.heroes.get(id)!;
    sim.gold = 0; // nothing to buy while the bot plays
    sim.items[0] = 'kiem_han_thach';
    room.world.setLevel(sim, 4);
    // a few inputs so the hero has a sequence going
    for (let seq = 1; seq <= 5; seq++) a.send(C2S.input, { seq, move: { x: 0, y: 0 }, aim: { x: 0, y: 0 } });
    await room.waitForNextPatch();

    a.reconnection.minUptime = 0;
    a.reconnection.minDelay = 300; // let the server see the drop before the retry
    void a.leave(false); // drop without consent: the SDK retries with its reconnection token
    await until(() => room.world.bots.has(id) && room.state.heroes.get(id)?.connected === false);
    expect(room.state.heroes.get(id)!.isBot).toBe(false); // still a player's hero
    expect(room.state.heroes.size).toBe(2);

    await until(() => !room.world.bots.has(id) && room.state.heroes.get(id)?.connected === true);
    expect(a.sessionId).toBe(sid);
    const after = room.world.heroes.get(id)!;
    expect(after).toBe(sim);
    expect(after.team).toBe('red');
    expect(after.gold).toBeLessThan(300); // passive gold only, not a fresh START_GOLD hero
    expect(after.items[0]).toBe('kiem_han_thach');
    expect(after.level).toBe(4);
    expect(room.state.heroes.get(id)!.sessionId).toBe(sid);

    // the client is live again: patches arrive and inputs above the bot's sequence are applied
    await a.waitForNextPatch();
    expect(a.state.heroes.get(id)!.x).toBeCloseTo(after.x);
    const seq = after.lastQueuedSeq + 1;
    a.send(C2S.input, { seq, move: { x: 1, y: 0 }, aim: { x: 0, y: 0 } });
    await until(() => after.lastInputSeq >= seq);
    for (const c of [stay, a]) await c.leave();
  });

  it('after the hold a bot takes the hero over for good; a consented leave is replaced at once', async () => {
    MatchRoom.reconnectHoldMs = 600;
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { seed: 12 });
    const stay = await colyseus.connectTo(room, { name: 'S', team: 'blue' });
    const a = await colyseus.connectTo(room, { name: 'A', team: 'red' });
    const b = await colyseus.connectTo(room, { name: 'B', team: 'red' });
    for (const c of [stay, a, b]) c.onMessage('*', () => {});
    await room.waitForNextPatch();
    const aid = heroIdOf(a.sessionId);
    const bid = heroIdOf(b.sessionId);
    room.world.heroes.get(aid)!.gold = 0;
    room.world.heroes.get(aid)!.items[0] = 'kiem_han_thach';

    a.reconnection.enabled = false; // never comes back
    void a.leave(false);
    await until(() => room.world.bots.has(aid) && room.state.heroes.get(aid)?.connected === false);
    expect(room.state.heroes.get(aid)!.isBot).toBe(false);
    await until(() => room.state.heroes.get(aid)?.isBot === true, 5000);
    const hs = room.state.heroes.get(aid)!;
    expect(hs.sessionId).toBe('');
    expect(hs.connected).toBe(true);
    expect(room.world.heroes.get(aid)!.items[0]).toBe('kiem_han_thach'); // same hero, kept items
    expect(room.world.bots.has(aid)).toBe(true);

    // consented leave: replaced right away (no hold)
    await b.leave();
    await until(() => room.state.heroes.get(bid)?.isBot === true, 2000);
    expect(room.world.bots.has(bid)).toBe(true);
    expect(room.state.heroes.size).toBe(3);
    const teams = [...room.state.heroes.values()].map((h) => h.team).sort();
    expect(teams).toEqual(['blue', 'red', 'red']);

    // a new player can still join the room
    const c = await colyseus.connectTo(room, { name: 'C', team: 'red' });
    c.onMessage('*', () => {});
    await room.waitForNextPatch();
    expect(room.state.heroes.size).toBe(4);
    for (const cl of [stay, c]) await cl.leave();
  });
});
