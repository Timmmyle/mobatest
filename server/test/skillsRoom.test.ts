/*
 * T3.1 room integration: heroId → HeroDef, levelSkill / cast messages, castFailed only to the caster,
 * castFx broadcast, skill state (ranks, cooldowns, zones, skill projectiles, statuses) synced, dev commands.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ColyseusTestServer } from '@colyseus/testing';
import { C2S, ROOM_MATCH, S2C, type CastFailedEvent, type CastFxEvent } from '@rift/shared';
import { createGameServer } from '../src/app';
import { heroIdOf, type MatchRoom } from '../src/rooms/MatchRoom';

const Y = 14 * 48 + 24;

describe('MatchRoom skills (T3.1)', () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    // boot() ignores the port for a Server instance (always 2568, used by matchRoom.test.ts):
    // listen ourselves on a separate port so both files can run in parallel.
    const server = createGameServer();
    await server.listen(2569);
    colyseus = new ColyseusTestServer(server);
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });

  it('pyra casts through messages; state and events reach the clients', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { mapId: 'test', seed: 5 });
    const pyra = await colyseus.connectTo(room, { name: 'P', team: 'blue', heroId: 'pyra' });
    const foe = await colyseus.connectTo(room, { name: 'F', team: 'red', devClass: 'tank' });
    await room.waitForNextPatch();
    const pid = heroIdOf(pyra.sessionId);
    const fid = heroIdOf(foe.sessionId);
    const p = room.world.heroes.get(pid)!;
    const f = room.world.heroes.get(fid)!;
    expect(room.state.heroes.get(pid)!.heroId).toBe('pyra');
    expect(room.state.heroes.get(fid)!.heroId).toBe('');
    expect(room.state.heroes.get(pid)!.skillPoints).toBe(1);
    room.world.setLevel(p, 2); // GD §4: 1 point per level → level 2 to learn skills 1 and 2
    p.x = 600;
    p.y = Y;
    f.x = 900;
    f.y = Y;

    const failsP: CastFailedEvent[] = [];
    const failsF: CastFailedEvent[] = [];
    const fx: CastFxEvent[] = [];
    pyra.onMessage(S2C.castFailed, (e: CastFailedEvent) => failsP.push(e));
    foe.onMessage(S2C.castFailed, (e: CastFailedEvent) => failsF.push(e));
    foe.onMessage(S2C.castFx, (e: CastFxEvent) => fx.push(e));
    for (const c of [pyra, foe]) c.onMessage('*', () => {});

    pyra.send(C2S.cast, { slot: 1, point: { x: 900, y: Y } }); // not learned yet
    for (let i = 0; i < 2; i++) await room.waitForNextTimestep();
    pyra.send(C2S.levelSkill, { slot: 1 });
    pyra.send(C2S.levelSkill, { slot: 2 });
    for (let i = 0; i < 3; i++) await room.waitForNextTimestep();
    pyra.send(C2S.cast, { slot: 2, point: { x: 900, y: Y } });
    pyra.send(C2S.cast, { slot: 1, point: { x: 900, y: Y } }); // same tick is fine: the fire wall has no cast time
    let sawShot = false;
    for (let i = 0; i < 10; i++) {
      await room.waitForNextTimestep();
      for (const ps of room.state.projectiles.values()) if (ps.skillId === 'pyra_1') sawShot = true;
    }
    await room.waitForNextPatch();
    await pyra.waitForNextPatch();

    expect(failsP.map((e) => e.reason)).toEqual(['notLearned']);
    expect(failsF).toHaveLength(0); // castFailed only goes to the caster
    expect(fx.some((e) => e.kind === 'zone' && e.skillId === 'pyra_2')).toBe(true);
    expect(sawShot).toBe(true);
    const ph = pyra.state.heroes.get(pid)!;
    expect([...ph.skillRanks]).toEqual([1, 1, 0]);
    expect(ph.cooldownEnds[1]).toBeGreaterThan(pyra.state.timeMs);
    expect(pyra.state.zones.size).toBe(1);
    const z = [...pyra.state.zones.values()][0]!;
    expect(z.shape).toBe('rect');
    expect(z.fx).toBe('firewall');
    const fh = pyra.state.heroes.get(fid)!;
    expect([...fh.statuses].some((s) => s.type === 'slow')).toBe(true);
    expect(fh.moveSpeed).toBeLessThan(330);

    // dev commands
    pyra.send(C2S.devSetLevel, { level: 4 });
    pyra.send(C2S.devResetCooldowns, {});
    pyra.send(C2S.devTeleport, { x: 300, y: Y });
    for (let i = 0; i < 3; i++) await room.waitForNextTimestep();
    expect(p.level).toBe(4);
    expect(p.cooldownEnds).toEqual([0, 0, 0]);
    expect(Math.abs(p.x - 300)).toBeLessThan(48);

    await pyra.leave();
    await foe.leave();
  });
});
