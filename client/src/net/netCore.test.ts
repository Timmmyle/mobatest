/*
 * End-to-end NetCore test with a fake authoritative server and 100 ms one-way lag:
 * local hero must move without jumps or rubber-banding, remote hero must be smooth.
 */
import { describe, expect, it } from 'vitest';
import { INPUT_STEP_MS, RIFT_MAP, TICK_MS, buildCollisionGrid, stepMove, type Vec2 } from '@rift/shared';
import type { HeroFrame, ServerFrame } from './frame';
import { NetCore } from './gameNet';

const SPEED = 340;
const RADIUS = 22;
const grid = buildCollisionGrid(RIFT_MAP);

function hero(id: string, sessionId: string, pos: Vec2, ack: number): HeroFrame {
  return {
    id, kind: 'hero', defId: '', team: 'blue', x: pos.x, y: pos.y, facing: 0, hp: 500, maxHp: 500, shield: 0,
    dead: false, statuses: [], radius: RADIUS, sessionId, name: id, level: 1, xp: 0, gold: 0, skillPoints: 1,
    skillRanks: [0, 0, 0], cooldownEnds: [0, 0, 0], items: ['', '', ''], kills: 0, deaths: 0, assists: 0,
    respawnAt: 0, connected: true, isLocal: false, moveSpeed: SPEED, lastInputSeq: ack,
  };
}

function run(lagMs: number, jitter: (i: number) => number) {
  const start = RIFT_MAP.bases.blue.heroSpawns[0]!;
  const core = new NetCore('me');
  const server = { me: { ...start }, other: { x: start.x, y: start.y - 100 }, ack: 0, queue: [] as { seq: number; move: Vec2 }[], budget: 0, time: 0 };
  const events: { at: number; fn: () => void }[] = [];
  const at = (t: number, fn: () => void) => events.push({ at: t, fn });

  const localRender: Vec2[] = [];
  const remoteRender: Vec2[] = [];
  let lastArrival = 0;
  const END = 4000;
  for (let now = 0; now <= END; now++) {
    // server tick (phase-shifted vs the client's send cadence)
    if (now % TICK_MS === 17) {
      server.budget = Math.min(server.budget + TICK_MS, 200);
      while (server.queue.length && server.budget >= INPUT_STEP_MS) {
        const i = server.queue.shift()!;
        server.budget -= INPUT_STEP_MS;
        server.me = stepMove(grid, server.me, i.move, SPEED, INPUT_STEP_MS, RADIUS);
        server.ack = i.seq;
      }
      server.other = stepMove(grid, server.other, { x: 1, y: 0 }, SPEED, TICK_MS, RADIUS);
      server.time += TICK_MS;
      const frame: ServerFrame = {
        timeMs: server.time, tick: server.time / TICK_MS, phase: 'playing', winner: '', mapId: RIFT_MAP.id,
        heroes: [hero('h_me', 'me', server.me, server.ack), hero('h_other', 'other', server.other, 0)],
        units: [], zones: [], projectiles: [],
      };
      const arrival = Math.max(lastArrival, now + lagMs + jitter(server.time));
      lastArrival = arrival;
      at(arrival, () => core.onFrame(frame, now2()));
    }
    // client sends input at 20 Hz, moving right after the first frames arrived
    if (now % INPUT_STEP_MS === 0 && now > 300) {
      core.setInput({ x: now < 3000 ? 1 : 0, y: 0 }, { x: 0, y: 0 });
      const msg = core.nextInput(now);
      at(now + lagMs, () => server.queue.push({ seq: msg.seq, move: msg.move }));
    }
    for (let i = 0; i < events.length; i++) {
      if (events[i]!.at <= now) {
        clock = now;
        events[i]!.fn();
        events.splice(i--, 1);
      }
    }
    // render at ~60 fps
    if (now % 16 === 0 && now > 600) {
      const s = core.snapshot(now);
      localRender.push({ x: s.local!.x, y: s.local!.y });
      const o = s.heroes.find((h) => h.id === 'h_other')!;
      remoteRender.push({ x: o.x, y: o.y });
    }
  }
  return { localRender, remoteRender, server, core };
}
let clock = 0;
const now2 = () => clock;

describe('NetCore with simulated lag', () => {
  for (const [name, lag, jitter] of [
    ['100ms lag', 100, () => 0],
    ['100ms lag + 30ms jitter', 100, (t: number) => ((t * 7919) % 31)],
  ] as const) {
    it(`local hero moves smoothly and ends exactly at the server position (${name})`, () => {
      const { localRender, server, core } = run(lag, jitter);
      const perFrameMax = (SPEED * 16) / 1000 + 1e-6; // never faster than real speed per frame
      for (let i = 1; i < localRender.length; i++) {
        const dx = localRender[i]!.x - localRender[i - 1]!.x;
        expect(dx).toBeGreaterThanOrEqual(-1e-6); // no rubber band backwards
        expect(dx).toBeLessThanOrEqual(perFrameMax * 1.6);
      }
      expect(localRender[localRender.length - 1]!.x - localRender[0]!.x).toBeGreaterThan(300);
      // after stopping, prediction == authority
      expect(core.predictor.position.x).toBeCloseTo(server.me.x, 6);
      expect(localRender[localRender.length - 1]!.x).toBeCloseTo(server.me.x, 3);
    });

    it(`remote hero is interpolated smoothly (${name})`, () => {
      const { remoteRender } = run(lag, jitter);
      const perFrame = (SPEED * 16) / 1000;
      expect(remoteRender[remoteRender.length - 1]!.x - remoteRender[20]!.x).toBeGreaterThan(300);
      // skip the warm-up while the clock settles
      for (let i = 20; i < remoteRender.length; i++) {
        const dx = remoteRender[i]!.x - remoteRender[i - 1]!.x;
        expect(dx).toBeGreaterThanOrEqual(-1e-6);
        expect(dx).toBeLessThanOrEqual(perFrame * 2);
      }
    });
  }

  it('returns an empty snapshot before the first frame', () => {
    const core = new NetCore('me');
    expect(core.snapshot(0)).toMatchObject({ local: null, heroes: [], phase: 'waiting' });
  });
});

describe('NetCore – projectiles and attack fields (T2.1)', () => {
  const frameAt = (t: number, projectiles: ServerFrame['projectiles'], me = hero('h_me', 'me', { x: 1000, y: 1000 }, 0)): ServerFrame => ({
    timeMs: t, tick: t / TICK_MS, phase: 'playing', winner: '', mapId: RIFT_MAP.id, heroes: [me], units: [], zones: [], projectiles,
  });
  const proj = (x: number) => ({ id: 'p1', ownerId: 'h_me', team: 'blue' as const, x, y: 500, angle: 0, radius: 8, fx: 'basic_marksman' });

  it('interpolates a projectile and keeps it until render time reaches its last sample', () => {
    const core = new NetCore('me');
    // server time == local time (offset 0); render time = now − 100
    core.onFrame(frameAt(1000, [proj(100)]), 1000);
    core.onFrame(frameAt(1050, [proj(160)]), 1050);
    core.onFrame(frameAt(1100, [proj(220)]), 1100);
    core.onFrame(frameAt(1150, []), 1150); // hit: removed from state
    expect(core.snapshot(1125).projectiles).toEqual([expect.objectContaining({ id: 'p1', x: 130 })]);
    expect(core.snapshot(1180).projectiles![0]!.x).toBeCloseTo(196, 6);
    expect(core.snapshot(1199).projectiles).toHaveLength(1);
    expect(core.snapshot(1201).projectiles).toHaveLength(0);
    expect(core.snapshot(1300).projectiles).toHaveLength(0);
  });

  it('does not draw a projectile before its first sample time', () => {
    const core = new NetCore('me');
    core.onFrame(frameAt(1000, []), 1000);
    core.onFrame(frameAt(1050, [proj(100)]), 1050);
    expect(core.snapshot(1060).projectiles).toHaveLength(0); // render time 960 < 1050
    expect(core.snapshot(1150).projectiles).toHaveLength(1);
  });

  it('exposes attackTargetId / attackingAt and faces the locked target while standing still', () => {
    const core = new NetCore('me');
    const me = { ...hero('h_me', 'me', { x: 1000, y: 1000 }, 0), attackTargetId: 'h_foe', attackingAt: 950 };
    const foe = { ...hero('h_foe', 'foe', { x: 1000, y: 1200 }, 0), team: 'red' as const };
    core.onFrame({ ...frameAt(1000, []), heroes: [me, foe] }, 1000);
    const s = core.snapshot(1000);
    expect(s.local!.attackTargetId).toBe('h_foe');
    expect(s.local!.attackingAt).toBe(950);
    expect(s.local!.facing).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe('NetCore – reconnection (T6.1)', () => {
  it('continues its input seq above an ack it never sent (a bot played the hero meanwhile)', () => {
    const core = new NetCore('me');
    const start = RIFT_MAP.bases.blue.heroSpawns[0]!;
    const frame = (t: number, ack: number): ServerFrame => ({
      timeMs: t, tick: t / TICK_MS, phase: 'playing', winner: '', mapId: RIFT_MAP.id,
      heroes: [hero('h_me', 'me', start, ack)], units: [], zones: [], projectiles: [],
    });
    core.onFrame(frame(50, 0), 0);
    core.setInput({ x: 1, y: 0 }, { x: 0, y: 0 });
    expect(core.nextInput(10).seq).toBe(1);
    expect(core.nextInput(60).seq).toBe(2);
    // back from a disconnect: the server acked seq 900 (bot inputs)
    core.onFrame(frame(100, 900), 100);
    expect(core.nextInput(110).seq).toBe(901);
    // normal acks below our seq change nothing
    core.onFrame(frame(150, 901), 150);
    expect(core.nextInput(160).seq).toBe(902);
  });
});
