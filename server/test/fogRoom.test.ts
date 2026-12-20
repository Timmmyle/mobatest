/*
 * M5 fog of war through the room: per-client StateView (heroes' visible-only fields, gated units /
 * projectiles / zones) and per-team event filtering. Real map, no bots.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ColyseusTestServer } from '@colyseus/testing';
import { C2S, ROOM_MATCH, S2C, TILE, isBushAt, isWalkableAt, type CastFxEvent, type DamageEvent } from '@rift/shared';
import { createGameServer } from '../src/app';
import { heroIdOf, type MatchRoom } from '../src/rooms/MatchRoom';
import { spawnWave } from '../src/sim/systems/minions';

const px = (c: number, r: number) => ({ x: c * TILE + TILE / 2, y: r * TILE + TILE / 2 });

describe('MatchRoom fog of war (M5)', () => {
  let colyseus: ColyseusTestServer;

  beforeAll(async () => {
    // own port (2567 / 5173: `npm run dev`; 2568–2573: other room tests)
    const server = createGameServer();
    await server.listen(2574);
    colyseus = new ColyseusTestServer(server);
  });
  afterAll(async () => {
    await colyseus.shutdown();
  });

  it('a client only receives enemies / monsters in its team vision; enemy towers always; events filtered', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { seed: 9 });
    const blue = await colyseus.connectTo(room, { name: 'B', team: 'blue', heroId: 'aldric' });
    const red = await colyseus.connectTo(room, { name: 'R', team: 'red', heroId: 'pyra' });
    const red2 = await colyseus.connectTo(room, { name: 'R2', team: 'red', heroId: 'elara' });
    const got = new Map<string, { damage: DamageEvent[]; castFx: CastFxEvent[] }>();
    for (const c of [blue, red, red2]) {
      const box = { damage: [] as DamageEvent[], castFx: [] as CastFxEvent[] };
      got.set(c.sessionId, box);
      c.onMessage('*', () => {});
      c.onMessage(S2C.damage, (e: DamageEvent) => box.damage.push(e));
      c.onMessage(S2C.castFx, (e: CastFxEvent) => box.castFx.push(e));
    }
    const patches = async (n: number) => {
      for (let i = 0; i < n; i++) {
        await room.waitForNextPatch();
        await Promise.all([blue, red, red2].map((c) => c.waitForNextPatch()));
      }
    };
    await patches(2);
    const bid = heroIdOf(blue.sessionId);
    const rid = heroIdOf(red.sessionId);
    const r2id = heroIdOf(red2.sessionId);
    const w = room.world;

    // spawns are in opposite corners: positions (and hp) of the enemy are withheld
    const seenRed = blue.state.heroes.get(rid)!;
    expect(seenRed).toBeDefined();
    expect(seenRed.name).toBe('R'); // still listed (scoreboard)
    expect(seenRed.x).toBeUndefined();
    expect(seenRed.hp).toBeUndefined();
    expect(red.state.heroes.get(bid)!.x).toBeUndefined();
    expect(red.state.heroes.get(r2id)!.x).toBeCloseTo(w.heroes.get(r2id)!.x); // ally: always

    // units: exactly own units + structures + what the team sees
    const expectUnits = (team: 'blue' | 'red') => {
      const out: string[] = [];
      for (const [id] of room.state.units) {
        const u = w.getUnit(id)!;
        if (u.team === team || u.kind === 'tower' || u.kind === 'nexus' || w.vision.visible[team].has(id)) out.push(id);
      }
      return out.sort();
    };
    const clientUnits = (c: typeof blue) => [...c.state.units.keys()].sort();
    expect(clientUnits(blue)).toEqual(expectUnits('blue'));
    expect(clientUnits(red)).toEqual(expectUnits('red'));
    const redTowers = [...room.state.units.values()].filter((u) => u.team === 'red' && u.kind === 'tower');
    expect(redTowers.length).toBeGreaterThan(0);
    for (const t of redTowers) expect(blue.state.units.get(t.id)?.x).toBeCloseTo(t.x);

    // monsters: force the camps up; far ones are not sent to blue
    for (const c of w.camps) c.spawnAt = 0;
    await patches(3);
    const monsters = [...room.state.units.values()].filter((u) => u.team === 'neutral');
    expect(monsters.length).toBeGreaterThan(0);
    const hiddenMonsters = monsters.filter((m) => !w.vision.visible.blue.has(m.id));
    expect(hiddenMonsters.length).toBeGreaterThan(0);
    for (const m of hiddenMonsters) expect(blue.state.units.has(m.id)).toBe(false);
    expect(clientUnits(blue)).toEqual(expectUnits('blue'));

    // walk blue next to a monster: it appears for blue. Pick one far from red towers (on the 3-lane map
    // some camps sit inside a tower's range: the tower would shoot blue and leak red projectiles below)
    const outOfRedTowerRange = (u: { x: number; y: number }) =>
      [...w.npcs.values()].every((t) => !t.structure || t.team !== 'red' || Math.hypot(t.x - u.x, t.y - u.y) > t.structure.range + 150);
    const m = hiddenMonsters.find((u) => outOfRedTowerRange({ x: u.x + 200, y: u.y }))!;
    expect(m).toBeDefined();
    w.devTeleport(bid, { x: m.x + 200, y: m.y });
    await patches(3);
    expect(blue.state.units.has(m.id)).toBe(true);
    // walk away: it disappears again; come back: it is sent again (current values)
    const back = { x: w.heroes.get(bid)!.x, y: w.heroes.get(bid)!.y };
    w.devTeleport(bid, w.map.bases.blue.fountain);
    await patches(3);
    expect(blue.state.units.has(m.id)).toBe(false);
    w.devTeleport(bid, back);
    await patches(3);
    expect(blue.state.units.get(m.id)?.hp).toBeCloseTo(w.getUnit(m.id)!.hp);
    // a seen monster that dies is removed on the client; a hidden one never showed up
    const other = hiddenMonsters.find((o) => o.id !== m.id && !w.vision.visible.blue.has(o.id));
    w.queueDamage({ sourceId: bid, targetId: m.id, amount: 1e6, damageType: 'true', isBasicAttack: false });
    if (other) w.queueDamage({ sourceId: bid, targetId: other.id, amount: 1e6, damageType: 'true', isBasicAttack: false });
    await patches(3);
    expect(room.state.units.has(m.id)).toBe(false);
    expect(blue.state.units.has(m.id)).toBe(false);
    expect(clientUnits(blue)).toEqual(expectUnits('blue'));

    // events: red (in the fog for blue) hits red2 → blue gets nothing, red gets the damage
    const box = got.get(blue.sessionId)!;
    box.damage.length = 0;
    box.castFx.length = 0;
    w.queueDamage({ sourceId: rid, targetId: r2id, amount: 5, damageType: 'true', isBasicAttack: false });
    // red casts a skill in the fog
    const rs = w.heroes.get(rid)!;
    red.send(C2S.levelSkill, { slot: 1 });
    await patches(2);
    red.send(C2S.cast, { slot: 1, point: { x: rs.x + 200, y: rs.y } });
    await patches(4);
    expect(got.get(red.sessionId)!.damage.some((e) => e.targetId === r2id)).toBe(true);
    expect(got.get(red.sessionId)!.castFx.some((e) => e.casterId === rid)).toBe(true);
    expect(box.damage.some((e) => e.targetId === r2id)).toBe(false);
    expect(box.castFx.some((e) => e.casterId === rid)).toBe(false);
    // no projectile of red reached blue's state
    for (const p of blue.state.projectiles.values()) expect(p.team).not.toBe('red');

    // bring red into blue's vision: position and hp arrive
    const bh = w.heroes.get(bid)!;
    // 400px away on open ground (not in a bush: a hider in a bush stays hidden)
    const spots = [
      { x: bh.x + 400, y: bh.y },
      { x: bh.x - 400, y: bh.y },
      { x: bh.x, y: bh.y + 400 },
      { x: bh.x, y: bh.y - 400 },
    ];
    const spot = spots.find((p) => isWalkableAt(w.map, p.x, p.y) && !isBushAt(w.map, p.x, p.y)) ?? spots[0]!;
    w.devTeleport(rid, spot);
    await patches(3);
    expect(blue.state.heroes.get(rid)!.x).toBeCloseTo(w.heroes.get(rid)!.x);
    expect(blue.state.heroes.get(rid)!.hp).toBeGreaterThan(0);
    box.damage.length = 0;
    w.queueDamage({ sourceId: rid, targetId: bid, amount: 5, damageType: 'true', isBasicAttack: false });
    await patches(2);
    expect(box.damage.some((e) => e.targetId === bid && e.sourceId === rid)).toBe(true);

    // a late joiner of blue gets the current fog in its first full state
    const late = await colyseus.connectTo(room, { name: 'L', team: 'blue' });
    late.onMessage('*', () => {});
    await room.waitForNextPatch();
    await late.waitForNextPatch();
    expect([...late.state.units.keys()].sort()).toEqual(expectUnits('blue'));
    expect(late.state.heroes.get(r2id)!.x).toBeUndefined();
    for (const c of [blue, red, red2, late]) await c.leave();
  });

  it('bush: an enemy hiding in a bush is withheld until a unit of the team enters the bush', async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { seed: 10 });
    const blue = await colyseus.connectTo(room, { name: 'B', team: 'blue' });
    const red = await colyseus.connectTo(room, { name: 'R', team: 'red' });
    for (const c of [blue, red]) c.onMessage('*', () => {});
    const patches = async (n: number) => {
      for (let i = 0; i < n; i++) {
        await room.waitForNextPatch();
        await Promise.all([blue, red].map((c) => c.waitForNextPatch()));
      }
    };
    const bid = heroIdOf(blue.sessionId);
    const rid = heroIdOf(red.sessionId);
    const w = room.world;
    // bush "near the blue buff" (cols 16–17, rows 48–50; open jungle floor east of it)
    w.devTeleport(rid, px(17, 49));
    w.devTeleport(bid, { x: px(17, 49).x + 320, y: px(17, 49).y });
    await patches(3);
    expect(w.heroes.get(rid)!.inBush).toBe(true);
    expect(blue.state.heroes.get(rid)!.x).toBeUndefined();
    expect(red.state.heroes.get(bid)!.x).toBeCloseTo(w.heroes.get(bid)!.x); // the hider sees out
    w.devTeleport(bid, px(16, 49));
    await patches(3);
    expect(w.heroes.get(bid)!.inBush).toBe(true);
    expect(blue.state.heroes.get(rid)!.x).toBeCloseTo(w.heroes.get(rid)!.x);
    for (const c of [blue, red]) await c.leave();
  });

  // 80 real 50 ms room ticks take ~5 s of wall clock on their own: the default 5 s timeout is too tight
  it('perf: 6 clients (3v3) + ~50 minions + jungle — per-client views and encoding stay cheap', { timeout: 15_000 }, async () => {
    const room = await colyseus.createRoom<MatchRoom>(ROOM_MATCH, { seed: 13 });
    const clients = [];
    for (let i = 0; i < 6; i++) {
      const c = await colyseus.connectTo(room, { name: `P${i}`, team: i % 2 ? 'red' : 'blue' });
      c.onMessage('*', () => {});
      clients.push(c);
    }
    const w = room.world;
    for (const c of w.camps) c.spawnAt = 0;
    for (let i = 0; i < 3; i++) spawnWave(w);
    // spread the heroes over the map so each team sees a different part of it
    const spots = [px(10, 40), px(80, 20), px(30, 52), px(60, 8), px(45, 20), px(45, 40)];
    clients.forEach((c, i) => w.devTeleport(heroIdOf(c.sessionId), spots[i]!));
    const step: number[] = [];
    const views: number[] = [];
    const update: number[] = [];
    let units = 0;
    for (let t = 0; t < 80; t++) {
      await room.waitForNextTimestep();
      if (t < 10) continue;
      step.push(w.lastStepMs);
      views.push(room.lastSyncViewsMs);
      update.push(room.lastUpdateMs);
      units = Math.max(units, room.state.units.size);
    }
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
    const encode = avg(update) - avg(step) - avg(views);
    console.log(
      `[perf room] units ${units}, clients 6: step ${avg(step).toFixed(3)} ms, syncViews ${avg(views).toFixed(3)} ms, ` +
        `patch encode+send ${encode.toFixed(3)} ms (${(encode / 6).toFixed(3)} ms/client), whole update ${avg(update).toFixed(3)} ms`,
    );
    const blueSees = clients[0]!.state.units.size;
    console.log(`[perf room] units on the server ${room.state.units.size}, seen by one blue client ${blueSees}`);
    expect(units).toBeGreaterThan(40);
    expect(avg(views)).toBeLessThan(1);
    expect(avg(update)).toBeLessThan(10);
    for (const c of clients) await c.leave();
  });
});
