/*
 * Headless bot simulation: npm run sim -- --bots 6 --seconds 60 [--url ws://host:port] [--seed N]
 * Without --url an in-process game server is started on an ephemeral port.
 * Checks: no errors / no unexpected disconnects, every observed hero position on a walkable RIFT_MAP tile,
 * every bot sees all N heroes, bots actually move. Exit code != 0 on any failure.
 */
import { Client, type Room } from '@colyseus/sdk';
import { C2S, RIFT_MAP, ROOM_MATCH, isWalkableAt, type InputMsg } from '@rift/shared';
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
}

function heroList(room: Room): { id: string; x: number; y: number }[] {
  const out: { id: string; x: number; y: number }[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const heroes = (room.state as any)?.heroes;
  heroes?.forEach((h: { x: number; y: number }, id: string) => out.push({ id, x: h.x, y: h.y }));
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
  console.log(`[sim] ${N} bots, ${SECONDS}s, seed ${SEED}, server ${url}`);

  const bots: BotStats[] = [];
  const client = new Client(url);
  // Join sequentially so everyone lands in the same room (maxClients 6).
  const first = await client.joinOrCreate(ROOM_MATCH, { name: 'bot0' });
  bots.push({ name: 'bot0', room: first, seq: 0, left: false, maxSeen: 0, samples: 0, travelled: 0 });
  for (let i = 1; i < N; i++) {
    const room = await client.joinById(first.roomId, { name: `bot${i}` });
    bots.push({ name: `bot${i}`, room, seq: 0, left: false, maxSeen: 0, samples: 0, travelled: 0 });
  }

  for (const b of bots) {
    b.room.onError((code, msg) => fail(`${b.name}: room error ${code} ${msg}`));
    b.room.onLeave((code) => {
      if (!b.left) {
        b.left = true;
        if (!finished) fail(`${b.name}: unexpected disconnect code=${code}`);
      }
    });
  }
  let finished = false;

  const rand = rng(SEED);
  const dirs: { x: number; y: number }[][] = bots.map(() => [{ x: 0, y: 0 }]);
  const cur = bots.map(() => ({ x: 0, y: 0 }));
  const holdTicks = bots.map(() => 0);
  const total = SECONDS * 20;

  await new Promise<void>((resolve) => {
    let tick = 0;
    const timer = setInterval(() => {
      tick++;
      bots.forEach((b, i) => {
        if (b.left) return;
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
    else if (b.travelled < 100 && SECONDS >= 10) fail(`${b.name}: barely moved (${b.travelled.toFixed(0)} px)`);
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
