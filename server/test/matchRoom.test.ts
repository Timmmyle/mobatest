import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boot, type ColyseusTestServer } from '@colyseus/testing';
import {
  C2S,
  MAX_PLAYERS,
  ROOM_MATCH,
  S2C,
  TILE,
  circleHitsWall,
  type DamageEvent,
  type DeathEvent,
  type InputMsg,
  type RespawnEvent,
} from '@rift/shared';
import { createGameServer } from '../src/app';
import { heroIdOf, type MatchRoom } from '../src/rooms/MatchRoom';
import { TEST_MAP } from '../src/sim';

describe('MatchRoom', () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    colyseus = await boot(createGameServer(), 2568);
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });

  it('accepts 6 clients, balances teams, spawns at team spawns and ticks', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { mapId: 'test', seed: 1 });
    const clients = [];
    for (let i = 0; i < MAX_PLAYERS; i++) clients.push(await colyseus.connectTo(room, { name: `P${i}` }));
    await room.waitForNextPatch();

    expect(room.state.mapId).toBe('test');
    expect(room.state.heroes.size).toBe(6);
    const heroes = [...room.state.heroes.values()];
    expect(heroes.filter((h) => h.team === 'blue')).toHaveLength(3);
    expect(heroes.filter((h) => h.team === 'red')).toHaveLength(3);
    const blueSpawns = heroes.filter((h) => h.team === 'blue').map((h) => ({ x: h.x, y: h.y }));
    expect(blueSpawns).toEqual(expect.arrayContaining([...TEST_MAP.bases.blue.heroSpawns]));
    for (const h of heroes) {
      expect(h.moveSpeed).toBeGreaterThan(0);
      expect(h.radius).toBeGreaterThan(0);
      expect(h.maxHp).toBeGreaterThan(0);
    }
    expect(room.state.tick).toBeGreaterThan(0);

    // a 7th client is refused
    await expect(colyseus.connectTo(room, { name: 'P7' })).rejects.toBeDefined();

    // the client side sees every hero too
    await clients[0]!.waitForNextPatch();
    expect(clients[0]!.state.heroes.size).toBe(6);

    for (const c of clients) await c.leave();
  });

  it('moves a hero from client input, acks the seq and never crosses walls', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { mapId: 'test', seed: 2 });
    const client = await colyseus.connectTo(room, { name: 'Mover', team: 'blue' });
    await room.waitForNextPatch();
    const id = heroIdOf(client.sessionId);
    const sim = room.world.heroes.get(id)!;
    const startX = sim.x;

    // walk right (+ a bogus 10× vector, must be normalized) for 30 ticks: hits the pillar / border
    let seq = 0;
    for (let i = 0; i < 30; i++) {
      const msg: InputMsg = { seq: ++seq, move: { x: 10, y: 0 }, aim: { x: 0, y: 0 } };
      client.send(C2S.input, msg);
      await room.waitForNextTimestep();
      expect(circleHitsWall(room.world.grid, sim.x, sim.y, sim.radius)).toBe(false);
    }
    // garbage and stale inputs must not crash the room
    client.send(C2S.input, { seq: 'x' });
    client.send(C2S.input, null);
    client.send(C2S.input, { seq: 1, move: { x: -1, y: 0 } });
    for (let i = 0; i < 5; i++) await room.waitForNextTimestep();
    await room.waitForNextPatch();

    const hero = room.state.heroes.get(id)!;
    expect(hero.lastInputSeq).toBe(seq);
    expect(hero.x).toBeGreaterThan(startX);
    // 30 inputs × 17px max
    expect(hero.x - startX).toBeLessThanOrEqual(30 * (hero.moveSpeed * 0.05) + 1e-6);
    expect(hero.x).toBeLessThanOrEqual(TEST_MAP.cols * TILE - TILE - hero.radius + 1e-6);

    // client receives the authoritative position
    await client.waitForNextPatch();
    const seen = client.state.heroes.get(id)!;
    expect(seen.x).toBeCloseTo(hero.x, 6);
    expect(seen.lastInputSeq).toBe(seq);

    await client.leave();
  });

  it('removes the hero from state and sim when the client leaves', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { mapId: 'test' });
    const stay = await colyseus.connectTo(room, {}); // keeps the room alive (autoDispose)
    const client = await colyseus.connectTo(room, {});
    await room.waitForNextPatch();
    const id = heroIdOf(client.sessionId);
    expect(room.world.heroes.has(id)).toBe(true);
    await client.leave();
    for (let i = 0; i < 20 && room.world.heroes.has(id); i++) await room.waitForNextTimestep();
    expect(room.world.heroes.has(id)).toBe(false);
    expect(room.state.heroes.has(id)).toBe(false);
    await stay.leave();
  });

  it('uses the real map by default', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, {});
    expect(room.state.mapId).not.toBe('test');
    expect(room.world.map.id).toBe(room.state.mapId);
  });

  // T2.1: devClass, attack messages, projectiles in state, damage/death/respawn events
  it('marksman kills a fighter through attack messages; events + projectiles are synced', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { mapId: 'test', seed: 3 });
    const shooter = await colyseus.connectTo(room, { name: 'S', team: 'blue', devClass: 'marksman' });
    const victim = await colyseus.connectTo(room, { name: 'V', team: 'red', devClass: 'nope' as never });
    await room.waitForNextPatch();
    const sid = heroIdOf(shooter.sessionId);
    const vid = heroIdOf(victim.sessionId);
    const s = room.world.heroes.get(sid)!;
    const v = room.world.heroes.get(vid)!;
    expect(room.state.heroes.get(sid)!.defId).toBe('dev-marksman');
    expect(room.state.heroes.get(vid)!.defId).toBe('dev-fighter'); // invalid devClass → default

    s.x = 600;
    s.y = 14 * 48 + 24;
    v.x = 1000;
    v.y = s.y;
    v.hp = 60;

    const damage: DamageEvent[] = [];
    const deaths: DeathEvent[] = [];
    const respawns: RespawnEvent[] = [];
    victim.onMessage(S2C.damage, (e: DamageEvent) => damage.push(e));
    victim.onMessage(S2C.death, (e: DeathEvent) => deaths.push(e));
    victim.onMessage(S2C.respawn, (e: RespawnEvent) => respawns.push(e));

    shooter.send(C2S.attack, { targetId: vid });
    let sawProjectile = false;
    for (let i = 0; i < 40 && !v.dead; i++) {
      await room.waitForNextTimestep();
      if (room.state.projectiles.size > 0) sawProjectile = true;
    }
    expect(sawProjectile).toBe(true);
    expect(v.dead).toBe(true);
    await room.waitForNextPatch();
    const vs = room.state.heroes.get(vid)!;
    expect(vs.dead).toBe(true);
    expect(vs.respawnAt).toBeGreaterThan(room.state.timeMs);
    expect(room.state.heroes.get(sid)!.kills).toBe(1);
    expect(room.state.heroes.get(sid)!.attackTargetId).toBe('');
    expect(room.state.heroes.get(sid)!.attackingAt).toBeGreaterThan(0);

    // fast-forward to the respawn
    room.world.heroes.get(vid)!.respawnAt = room.world.timeMs + 100;
    for (let i = 0; i < 6; i++) await room.waitForNextTimestep();
    await victim.waitForNextPatch();
    expect(damage.length).toBeGreaterThan(0);
    expect(damage[0]).toMatchObject({ sourceId: sid, targetId: vid, source: 'basic', damageType: 'physical' });
    expect(deaths).toEqual([expect.objectContaining({ unitId: vid, killerId: sid, unitKind: 'hero' })]);
    expect(respawns).toEqual([expect.objectContaining({ unitId: vid })]);
    expect(victim.state.heroes.get(vid)!.dead).toBe(false);

    shooter.send(C2S.stopAttack, {});
    shooter.send(C2S.attack, { bogus: true });
    await room.waitForNextTimestep();
    await shooter.leave();
    await victim.leave();
  });
});
