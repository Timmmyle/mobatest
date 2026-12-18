/*
 * Headless bot simulation: npm run sim -- --bots 6 --seconds 60 [--url ws://host:port] [--seed N]
 * Without --url an in-process game server is started on an ephemeral port.
 *
 * Default mode (random walk) checks: no errors / no unexpected disconnects, every observed hero position on a
 * walkable RIFT_MAP tile, every bot sees all N heroes, bots actually move. Exit code != 0 on any failure.
 *
 * Fight mode: npm run sim -- --mode fight --bots 6 --seconds 60 [--classes fighter,marksman,...]
 *   Bots pick a devClass, walk their team's lane waypoints toward the enemy, then send `attack {targetId}`
 *   (re-sent every 200 ms like a held mouse button) at the nearest enemy hero within 900 px.
 *   Extra checks: >= 1 damage, death and respawn event; hp within [0, maxHp]; kills/deaths scoreboard consistent.
 */
import { Client, type Room } from '@colyseus/sdk';
import { C2S, RIFT_MAP, ROOM_MATCH, S2C, isWalkableAt, type HeroClass, type InputMsg } from '@rift/shared';
import { createGameServer } from '../../server/src/app';

function arg(name: string, def: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : def;
}

/** Small seeded RNG (mulberry32) so bot behaviour is repeatable. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const N = Number(arg('bots', '6'));
const SECONDS = Number(arg('seconds', '60'));
const SEED = Number(arg('seed', '1234'));
const URL = arg('url', '');
const MODE = arg('mode', 'random');
const FIGHT = MODE === 'fight';
const CLASS_CYCLE = arg('classes', 'fighter,marksman,tank,mage,assassin,fighter').split(',') as HeroClass[];
const classOf = (i: number): HeroClass => CLASS_CYCLE[i % CLASS_CYCLE.length]!;

const failures: string[] = [];
const fail = (msg: string): void => {
  if (failures.length < 50) failures.push(msg);
};

interface BotStats {
  name: string;
  room: Room;
  seq: number;
  left: boolean;
  maxSeen: number;
  samples: number;
  travelled: number;
  last?: { x: number; y: number };
  team: 'blue' | 'red';
  lane: number;
  wp: number;
  wasDead: boolean;
}

interface SeenHero {
  id: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  dead: boolean;
  team: string;
  kills: number;
  deaths: number;
}

function heroList(room: Room): SeenHero[] {
  const out: SeenHero[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const heroes = (room.state as any)?.heroes;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  heroes?.forEach((h: any, id: string) =>
    out.push({ id, x: h.x, y: h.y, hp: h.hp, maxHp: h.maxHp, dead: h.dead, team: h.team, kills: h.kills, deaths: h.deaths }),
  );
  return out;
}

async function main(): Promise<void> {
  let server: ReturnType<typeof createGameServer> | undefined;
  let url = URL;
  if (!url) {
    server = createGameServer();
    await server.listen(0);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const port = (server as any).transport?.server?.address?.()?.port;
    if (!port) throw new Error('cannot determine ephemeral server port');
    url = `ws://127.0.0.1:${port}`;
  }
  console.log(`[sim] ${N} bots, ${SECONDS}s, seed ${SEED}, mode ${MODE}, server ${url}`);
  const ev = { damage: 0, death: 0, respawn: 0 };

  const bots: BotStats[] = [];
  const client = new Client(url);
  const mk = (i: number, room: Room): BotStats => ({
    name: `bot${i}`, room, seq: 0, left: false, maxSeen: 0, samples: 0, travelled: 0, team: 'blue', lane: Math.floor(i / 2) % 2, // bots alternate teams, so i/2 pairs a blue with a red bot per lane
     wp: 0, wasDead: false,
  });
  const opts = (i: number) => ({ name: `bot${i}`, ...(FIGHT ? { devClass: classOf(i) } : {}) });
  // Join sequentially so everyone lands in the same room (maxClients 6).
  const first = await client.joinOrCreate(ROOM_MATCH, opts(0));
  bots.push(mk(0, first));
  for (let i = 1; i < N; i++) {
    const room = await client.joinById(first.roomId, opts(i));
    bots.push(mk(i, room));
  }

  let finished = false;
  for (const b of bots) {
    b.room.onError((code, msg) => fail(`${b.name}: room error ${code} ${msg}`));
    b.room.onLeave((code) => {
      if (!b.left) {
        b.left = true;
        if (!finished) fail(`${b.name}: unexpected disconnect code=${code}`);
      }
    });
    // Events are broadcast to every client: count them once (bot0), swallow the rest to avoid "no handler" noise.
    const count = b === bots[0];
    b.room.onMessage(S2C.damage, () => void (count && ev.damage++));
    b.room.onMessage(S2C.death, () => void (count && ev.death++));
    b.room.onMessage(S2C.respawn, () => void (count && ev.respawn++));
    b.room.onMessage('*', () => {});
  }

  const rand = rng(SEED);
  const dirs = bots.map(() => 0);
  void dirs;
  const cur = bots.map(() => ({ x: 0, y: 0 }));
  const holdTicks = bots.map(() => 0);
  const total = SECONDS * 20;
  let hpErrors = 0;
  const lanePoints = (b: BotStats) => RIFT_MAP.lanes[b.lane % RIFT_MAP.lanes.length]!.waypoints[b.team];

  /** One tick of fight behaviour: observe + validate, attack nearest enemy within 900 px, else walk the lane. */
  function fightTick(b: BotStats, tick: number): void {
    const heroes = heroList(b.room);
    b.maxSeen = Math.max(b.maxSeen, heroes.length);
    for (const h of heroes) {
      if (!isWalkableAt(RIFT_MAP, h.x, h.y)) fail(`${b.name}: hero ${h.id} at (${h.x.toFixed(1)},${h.y.toFixed(1)}) on non-walkable tile (tick ${tick})`);
      if (h.hp < 0 || h.hp > h.maxHp + 1e-6) {
        if (hpErrors++ < 5) fail(`${b.name}: hero ${h.id} hp ${h.hp} outside [0, ${h.maxHp}] (tick ${tick})`);
      }
    }
    const me = heroes.find((h) => h.id === `hero_${b.room.sessionId}`);
    if (!me) return;
    if (b.last) b.travelled += Math.hypot(me.x - b.last.x, me.y - b.last.y);
    b.last = { x: me.x, y: me.y };
    b.samples++;
    b.team = me.team as 'blue' | 'red';
    const idle: InputMsg = { seq: ++b.seq, move: { x: 0, y: 0 }, aim: { x: me.x, y: me.y } };
    if (me.dead) {
      b.wasDead = true;
      b.room.send(C2S.input, idle);
      return;
    }
    if (b.wasDead) {
      // respawned: restart the lane walk from the nearest waypoint
      b.wasDead = false;
      const pts = lanePoints(b);
      let best = 0;
      pts.forEach((p, k) => {
        if (Math.hypot(p.x - me.x, p.y - me.y) < Math.hypot(pts[best]!.x - me.x, pts[best]!.y - me.y)) best = k;
      });
      b.wp = best;
    }
    let foe: SeenHero | undefined;
    let foeD = 900;
    for (const h of heroes) {
      if (h.team === me.team || h.dead) continue;
      const d = Math.hypot(h.x - me.x, h.y - me.y);
      if (d < foeD) {
        foeD = d;
        foe = h;
      }
    }
    if (foe) {
      if (tick % 4 === 0) b.room.send(C2S.attack, { targetId: foe.id }); // like a held mouse button (~200 ms)
      b.room.send(C2S.input, { ...idle, aim: { x: foe.x, y: foe.y } });
      return;
    }
    const pts = lanePoints(b);
    while (b.wp < pts.length - 1 && Math.hypot(pts[b.wp]!.x - me.x, pts[b.wp]!.y - me.y) < 90) b.wp++;
    const t = pts[b.wp]!;
    const len = Math.hypot(t.x - me.x, t.y - me.y) || 1;
    b.room.send(C2S.input, { seq: ++b.seq, move: { x: (t.x - me.x) / len, y: (t.y - me.y) / len }, aim: t });
  }

  await new Promise<void>((resolve) => {
    let tick = 0;
    const timer = setInterval(() => {
      tick++;
      bots.forEach((b, i) => {
        if (b.left) return;
        if (FIGHT) {
          fightTick(b, tick);
          return;
        }
        if (holdTicks[i]! <= 0) {
          // pick a new random direction (incl. diagonal / idle) for 0.3-2 s; bias keeps pushing into walls sometimes
          const a = Math.floor(rand() * 9);
          const table = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
          const [x, y] = table[a]!;
          cur[i] = { x: x!, y: y! };
          holdTicks[i] = 6 + Math.floor(rand() * 34);
        }
        holdTicks[i]!--;
        const m = cur[i]!;
        const len = Math.hypot(m.x, m.y) || 1;
        const msg: InputMsg = {
          seq: ++b.seq,
          move: { x: m.x / len, y: m.y / len },
          aim: { x: rand() * RIFT_MAP.cols * RIFT_MAP.tileSize, y: rand() * RIFT_MAP.rows * RIFT_MAP.tileSize },
        };
        b.room.send(C2S.input, msg);

        // observe state
        const heroes = heroList(b.room);
        b.maxSeen = Math.max(b.maxSeen, heroes.length);
        for (const h of heroes) {
          if (!isWalkableAt(RIFT_MAP, h.x, h.y)) fail(`${b.name}: hero ${h.id} at (${h.x.toFixed(1)},${h.y.toFixed(1)}) on non-walkable tile (tick ${tick})`);
          if (b.room.sessionId && h.id === `hero_${b.room.sessionId}`) {
            if (b.last) b.travelled += Math.hypot(h.x - b.last.x, h.y - b.last.y);
            b.last = { x: h.x, y: h.y };
            b.samples++;
          }
        }
      });
      if (tick >= total) {
        clearInterval(timer);
        resolve();
      }
    }, 50);
  });

  await new Promise((r) => setTimeout(r, 300)); // final state flush
  for (const b of bots) {
    const n = heroList(b.room).length;
    b.maxSeen = Math.max(b.maxSeen, n);
    if (n !== N) fail(`${b.name}: sees ${n} heroes at end, expected ${N}`);
    if (b.maxSeen < N) fail(`${b.name}: never saw all ${N} heroes (max ${b.maxSeen})`);
    if (b.samples === 0) fail(`${b.name}: own hero never observed`);
    else if (!FIGHT && b.travelled < 100 && SECONDS >= 10) fail(`${b.name}: barely moved (${b.travelled.toFixed(0)} px)`);
    if (FIGHT && b.travelled < 100 && SECONDS >= 10) fail(`${b.name}: barely moved (${b.travelled.toFixed(0)} px)`);
  }

  if (FIGHT) {
    const hs = heroList(bots[0]!.room);
    const kills = hs.reduce((s, h) => s + h.kills, 0);
    const deaths = hs.reduce((s, h) => s + h.deaths, 0);
    console.log(`[sim] events: damage=${ev.damage} death=${ev.death} respawn=${ev.respawn}; scoreboard kills=${kills} deaths=${deaths}`);
    if (ev.damage === 0) fail('fight: no damage event observed');
    if (ev.death < 1) fail('fight: no death event observed');
    if (ev.respawn < 1) fail('fight: no respawn event observed');
    if (deaths !== ev.death) fail(`fight: scoreboard deaths ${deaths} != death events ${ev.death}`);
  }

  finished = true;
  for (const b of bots) {
    console.log(`[sim] ${b.name}: samples=${b.samples} travelled=${b.travelled.toFixed(0)}px maxSeen=${b.maxSeen}`);
    await b.room.leave().catch(() => {});
  }
  await server?.gracefullyShutdown?.(false).catch(() => {});

  if (failures.length) {
    console.error(`[sim] FAILED (${failures.length} problems):\n - ${failures.join('\n - ')}`);
    process.exit(1);
  }
  console.log('[sim] OK');
  process.exit(0);
}

main().catch((err) => {
  console.error('[sim] crashed:', err);
  process.exit(1);
});
