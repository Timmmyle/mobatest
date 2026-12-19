/*
 * M4 room integration: towers / nexus / monsters synced in MatchState.units (invulnerable, targetId),
 * hero xp / gold synced, nexus destruction ends the match (phase, winner, gameOver event).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ColyseusTestServer } from '@colyseus/testing';
import { JUNGLE_CAMPS, RIFT_MAP, S2C, START_GOLD, ROOM_MATCH, type GameOverEvent } from '@rift/shared';
import { createGameServer } from '../src/app';
import { heroIdOf, type MatchRoom } from '../src/rooms/MatchRoom';

describe('MatchRoom structures / jungle / economy (M4)', () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    const server = createGameServer();
    await server.listen(2570);
    colyseus = new ColyseusTestServer(server);
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });

  it('syncs structures, monsters, gold and the end of the match', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { seed: 9 });
    const blue = await colyseus.connectTo(room, { name: 'B', team: 'blue', devClass: 'fighter' });
    const over: GameOverEvent[] = [];
    blue.onMessage(S2C.gameOver, (e: GameOverEvent) => over.push(e));
    blue.onMessage('*', () => {});
    await room.waitForNextPatch();

    const towers = [...room.state.units.values()].filter((u) => u.kind === 'tower');
    expect(towers).toHaveLength(RIFT_MAP.towers.length);
    const inner = room.state.units.get('red-top-inner') ?? room.state.units.get('red-bot-inner')!;
    expect(inner.invulnerable).toBe(true);
    expect(inner.maxHp).toBeGreaterThan(0);
    expect(room.state.units.get('red-nexus')!.invulnerable).toBe(true);

    const hid = heroIdOf(blue.sessionId);
    const hero = room.state.heroes.get(hid)!;
    expect(hero.gold).toBe(START_GOLD);
    expect(hero.xp).toBe(0);

    // monsters appear at their first spawn time (fast-forward the sim)
    const w = room.world;
    while (w.timeMs <= JUNGLE_CAMPS.normal!.firstSpawnMs) w.step();
    w.drainEvents();
    for (let i = 0; i < 2; i++) await room.waitForNextTimestep();
    const monsters = [...room.state.units.values()].filter((u) => u.kind === 'monster');
    expect(monsters.length).toBeGreaterThan(0);
    expect(monsters[0]!.team).toBe('neutral');
    expect(room.state.heroes.get(hid)!.gold).toBeGreaterThan(START_GOLD);

    // destroy red structures in protection order
    const ids = [...w.npcs.values()].filter((n) => n.team === 'red' && n.structure).map((n) => n.id);
    const order = ['outer', 'inner', 'nexus', 'core'];
    for (const tier of order) {
      for (const id of ids) {
        if (w.npcs.get(id)!.structure!.tier !== tier) continue;
        w.queueDamage({ sourceId: hid, targetId: id, amount: 1e7, damageType: 'true', isBasicAttack: false });
      }
      w.step();
      w.step();
    }
    expect(w.phase).toBe('ended');
    w.drainEvents(); // events of the manual steps are not broadcast (the room only sends its own ticks)
    for (let i = 0; i < 2; i++) await room.waitForNextTimestep();
    expect(room.state.phase).toBe('ended');
    expect(room.state.winner).toBe('blue');
    expect(room.state.units.get('red-nexus')!.dead).toBe(true);
    void over;
  });

  it('broadcasts gameOver when the nexus falls during a room tick', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { seed: 10 });
    const red = await colyseus.connectTo(room, { name: 'R', team: 'red', devClass: 'fighter' });
    const over: GameOverEvent[] = [];
    red.onMessage(S2C.gameOver, (e: GameOverEvent) => over.push(e));
    red.onMessage('*', () => {});
    await room.waitForNextPatch();
    const w = room.world;
    for (const n of w.npcs.values()) if (n.team === 'blue' && n.structure && n.structure.tier !== 'core') n.dead = true;
    w.rebuildObstacles();
    w.queueDamage({ sourceId: heroIdOf(red.sessionId), targetId: 'blue-nexus', amount: 1e7, damageType: 'true', isBasicAttack: false });
    for (let i = 0; i < 6 && over.length === 0; i++) await room.waitForNextPatch();
    expect(over).toEqual([{ winner: 'red', durationMs: expect.any(Number) }]);
    expect(room.state.winner).toBe('red');
  });
});
