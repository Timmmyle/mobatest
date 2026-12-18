import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, type ColyseusTestServer } from '@colyseus/testing';
import { ROOM_MATCH } from '@rift/shared';
import { createGameServer } from '../src/app';
import type { MatchRoom } from '../src/rooms/MatchRoom';

describe('MatchRoom (skeleton)', () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    colyseus = await boot(createGameServer(), 2568);
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });

  it('accepts clients, balances teams and ticks', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, {});
    const c1 = await colyseus.connectTo(room, { name: 'A' });
    const c2 = await colyseus.connectTo(room, { name: 'B' });
    await room.waitForNextPatch();

    expect(room.state.heroes.size).toBe(2);
    const teams = [...room.state.heroes.values()].map((h) => h.team).sort();
    expect(teams).toEqual(['blue', 'red']);
    expect(room.state.tick).toBeGreaterThan(0);

    await c1.leave();
    await c2.leave();
  });
});
