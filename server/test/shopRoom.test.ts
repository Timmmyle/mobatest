/*
 * M5 room integration: buy / sell / recall messages, HeroState.items / cs / recallStartAt / recallEndsAt,
 * `shop` event only to the buyer.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ColyseusTestServer } from '@colyseus/testing';
import { C2S, ITEMS, ITEM_SLOTS, RECALL_MS, ROOM_MATCH, S2C, START_GOLD, type ShopEvent } from '@rift/shared';
import { createGameServer } from '../src/app';
import { heroIdOf, type MatchRoom } from '../src/rooms/MatchRoom';

describe('MatchRoom shop / recall (M5)', () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    // own port (2568–2572 are used by the other room tests; 2567 / 5173 by `npm run dev`)
    const server = createGameServer();
    await server.listen(2573);
    colyseus = new ColyseusTestServer(server);
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });

  it('buy / sell / recall through messages; state synced; shop event only to the buyer', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { mapId: 'test', seed: 3 });
    const p = await colyseus.connectTo(room, { name: 'P', team: 'blue', devClass: 'fighter' });
    const q = await colyseus.connectTo(room, { name: 'Q', team: 'red', devClass: 'fighter' });
    const pShop: ShopEvent[] = [];
    const qShop: ShopEvent[] = [];
    p.onMessage(S2C.shop, (e: ShopEvent) => pShop.push(e));
    q.onMessage(S2C.shop, (e: ShopEvent) => qShop.push(e));
    for (const c of [p, q]) c.onMessage('*', () => {});
    await room.waitForNextPatch();
    const pid = heroIdOf(p.sessionId);

    p.send(C2S.buy, { itemId: 'gio_toc_hai' });
    p.send(C2S.buy, { itemId: 'khien_thanh_tri' }); // too expensive
    for (let i = 0; i < 3; i++) await room.waitForNextTimestep();
    await room.waitForNextPatch();
    await p.waitForNextPatch();
    const hs = p.state.heroes.get(pid)!;
    expect([...hs.items]).toEqual(['gio_toc_hai', ...Array.from({ length: ITEM_SLOTS - 1 }, () => '')]);
    expect(hs.gold).toBeGreaterThanOrEqual(START_GOLD - ITEMS.gio_toc_hai!.cost);
    expect(pShop.map((e) => [e.itemId, e.ok, e.reason])).toEqual([
      ['gio_toc_hai', true, undefined],
      ['khien_thanh_tri', false, 'gold'],
    ]);
    expect(qShop).toHaveLength(0);

    p.send(C2S.sell, { slot: 0 });
    for (let i = 0; i < 3; i++) await room.waitForNextTimestep();
    await room.waitForNextPatch();
    await p.waitForNextPatch();
    expect([...p.state.heroes.get(pid)!.items]).toEqual(Array.from({ length: ITEM_SLOTS }, () => ''));

    p.send(C2S.recall, {});
    for (let i = 0; i < 3; i++) await room.waitForNextTimestep();
    await room.waitForNextPatch();
    await p.waitForNextPatch();
    const r = p.state.heroes.get(pid)!;
    expect(r.recallEndsAt - r.recallStartAt).toBe(RECALL_MS);
    expect(r.cs).toBe(0);

    await p.leave();
    await q.leave();
  });
});
