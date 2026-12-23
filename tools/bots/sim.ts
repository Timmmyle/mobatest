/*
 * Headless bot simulation: npm run sim -- --bots 10 --seconds 60 [--url ws://host:port] [--seed N]
 * Without --url an in-process game server is started on an ephemeral port.
 *
 * Default mode (random walk) checks: no errors / no unexpected disconnects, every observed hero position on a
 * walkable RIFT_MAP tile, every bot sees all N heroes, bots actually move. Exit code != 0 on any failure.
 *
 * Fight mode: npm run sim -- --mode fight --bots 6 --seconds 60 [--classes fighter,marksman,...]
 *   Bots pick a devClass, walk their team's lane waypoints toward the enemy, then send `attack {targetId}`
 *   (re-sent every 200 ms like a held mouse button) at the nearest enemy hero within 900 px.
 *   Extra checks: >= 1 damage, death and respawn event; hp within [0, maxHp]; kills/deaths scoreboard consistent.
 *
 * Skills mode (T3 / G3): npm run sim -- --mode skills --bots 6 --seconds 60
 *   Like fight mode, but every bot plays a random HeroDef (aldric | pyra | elara; the first 3 bots get one each),
 *   uses devSetLevel 8, spends skill points (ult first), and casts skills 3/1/2 at the nearest enemy hero in range.
 *   Extra checks: skill damage events (source 'skill') and castFx events (slot 1-3) observed, every bot learned skills,
 *   no unexpected castFailed reason ('dead'/'busy'/'cooldown' are tolerated), death observed, hp in [0, maxHp].
 *
 * Server-bot mode (T5.1 / T6.1): npm run sim -- --mode bots --bots 10 --seconds 600 [--seed N]
 *   No network: an in-process sim World on RIFT_MAP with N server-side hero bots (alternating teams) plus
 *   lane minions, towers and jungle. Prints per-minute progress, tick timings (avg / max / max after warm-up /
 *   ticks over 5 ms) and a final summary (kills, towers destroyed, winner, camps cleared + monsters killed per
 *   team, bot stuck counters, role / lane / stats per bot). Fails on exceptions, heroes off walkable ground or
 *   HP out of range.
 */
import { Client, type Room } from '@colyseus/sdk';
import { C2S, HEROES, MAX_PLAYERS, RIFT_MAP, ROOM_MATCH, S2C, TICK_MS, isWalkableAt, type HeroClass, type HeroDef, type InputMsg } from '@rift/shared';
import { World } from '../../server/src/sim';
import { teamPlanners } from '../../server/src/sim/bots/team';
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
const SKILLS = MODE === 'skills';
const FIGHT = MODE === 'fight' || SKILLS;
const HERO_IDS = ['aldric', 'pyra', 'elara'];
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
  level: number;
  skillPoints: number;
  ranks: number[];
  cds: number[];
  heroId: string;
}

function heroList(room: Room): SeenHero[] {
  const out: SeenHero[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const heroes = (room.state as any)?.heroes;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  heroes?.forEach((h: any, id: string) =>
    out.push({
        id, x: h.x, y: h.y, hp: h.hp, maxHp: h.maxHp, dead: h.dead, team: h.team, kills: h.kills, deaths: h.deaths,
        level: h.level ?? 1, skillPoints: h.skillPoints ?? 0, ranks: Array.from(h.skillRanks ?? []), cds: Array.from(h.cooldownEnds ?? []),
        heroId: h.heroId ?? '',
      }),
  );
  return out;
}

/** First 3 bots get one hero each (shuffled), the rest random: every sample hero is exercised, order is seeded. */
function bots0Picks(r: () => number): string[] {
  const out = [...HERO_IDS].sort(() => r() - 0.5);
  for (let i = 3; i < 64; i++) out.push(HERO_IDS[Math.floor(r() * HERO_IDS.length)]!);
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
  const ev = { damage: 0, death: 0, respawn: 0, skillDamage: 0, castFx: 0 };
  const castFails: Record<string, number> = {};
  const casts: Record<string, number> = {};

  const bots: BotStats[] = [];
  const client = new Client(url);
  const mk = (i: number, room: Room): BotStats => ({
    name: `bot${i}`, room, seq: 0, left: false, maxSeen: 0, samples: 0, travelled: 0, team: 'blue', lane: Math.floor(i / 2) % 2, // bots alternate teams, so i/2 pairs a blue with a red bot per lane
     wp: 0, wasDead: false,
  });
  const pickRand = rng(SEED + 17);
  const heroPick = bots0Picks(pickRand);
  const opts = (i: number) => ({
    name: `bot${i}`,
    ...(SKILLS ? { heroId: heroPick[i]! } : FIGHT ? { devClass: classOf(i) } : {}),
  });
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
    b.room.onMessage(S2C.damage, (d: { source?: string }) => {
      if (!count) return;
      ev.damage++;
      if (d?.source === 'skill') ev.skillDamage++;
    });
    b.room.onMessage(S2C.castFx, (d: { slot?: number }) => {
      if (count && (d?.slot ?? 0) > 0) ev.castFx++;
    });
    b.room.onMessage(S2C.castFailed, (d: { reason?: string }) => {
      castFails[d?.reason ?? '?'] = (castFails[d?.reason ?? '?'] ?? 0) + 1;
    });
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

  /** Skills mode: level up, spend points (ult first), cast ready skills at the foe in range. */
  function skillsTick(b: BotStats, me: SeenHero, foe: SeenHero | undefined, tick: number): void {
    if (me.level < 8 && tick % 10 === 1) b.room.send(C2S.devSetLevel, { level: 8 });
    if (me.skillPoints > 0 && tick % 2 === 0) {
      const order = [3, 1, 2];
      const slot = order.find((s) => (me.ranks[s - 1] ?? 0) < (s === 3 ? 2 : 4));
      if (slot) b.room.send(C2S.levelSkill, { slot });
    }
    if (!foe) return;
    const def = HEROES[me.heroId];
    if (!def) return;
    const now = (b.room.state as { timeMs?: number }).timeMs ?? 0;
    const d = Math.hypot(foe.x - me.x, foe.y - me.y);
    for (const slot of [3, 1, 2] as const) {
      const sk = def.skills[slot - 1]!;
      if ((me.ranks[slot - 1] ?? 0) <= 0 || (me.cds[slot - 1] ?? 0) > now) continue;
      if (d > Math.min(sk.castRange, 900) * 0.9) continue;
      b.room.send(C2S.cast, { slot, point: { x: foe.x, y: foe.y }, targetId: foe.id });
      casts[def.id + slot] = (casts[def.id + slot] ?? 0) + 1;
      break; // one cast per tick
    }
  }

  /** One tick of fight behaviour: observe + validate, attack nearest enemy within 900 px, else walk the lane. */
  function fightTick(b: BotStats, tick: number): void {
    const heroes = heroList(b.room);
    b.maxSeen = Math.max(b.maxSeen, heroes.length);
    for (const h of heroes) {
      if (!Number.isFinite(h.x) || !Number.isFinite(h.y)) continue; // enemy hidden by fog / bush / stealth (M5)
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
    if (SKILLS) skillsTick(b, me, foe, tick);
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
          if (!Number.isFinite(h.x) || !Number.isFinite(h.y)) continue; // enemy hidden by fog / bush / stealth (M5)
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

  if (SKILLS) {
    const hs = heroList(bots[0]!.room);
    console.log(`[sim] skills: heroes=${bots.map((_, i) => heroPick[i]).join(',')} skillDamage=${ev.skillDamage} castFx=${ev.castFx} casts=${JSON.stringify(casts)} castFailed=${JSON.stringify(castFails)}`);
    if (ev.skillDamage === 0) fail("skills: no damage event with source 'skill'");
    if (ev.castFx === 0) fail('skills: no castFx event for slots 1-3');
    if (ev.damage === 0) fail('skills: no damage event observed');
    if (ev.death < 1) fail('skills: no death event observed');
    for (const h of hs) if (h.ranks.every((r) => r === 0)) fail(`skills: hero ${h.id} never learned a skill`);
    for (const h of hs) if (h.ranks[2] === 0 && h.level >= 4) fail(`skills: hero ${h.id} (lv ${h.level}) has no ult rank`);
    for (const reason of Object.keys(castFails)) {
      if (!['cooldown', 'noTarget', 'busy', 'dead', 'stunned', 'silenced', 'rooted'].includes(reason)) fail(`skills: unexpected castFailed reason ${reason}`);
    }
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

/** --mode bots: headless in-process match driven by server-side bots (no network). */
function runServerBots(): void {
  const w = new World({ map: RIFT_MAP, seed: SEED, heroDefs: HEROES as Readonly<Record<string, HeroDef>> });
  const ids = Object.keys(HEROES).sort();
  for (let i = 0; i < Math.min(N, MAX_PLAYERS); i++) {
    const team = i % 2 === 0 ? 'blue' : 'red';
    const h = w.addHero({ id: `bot_${i}`, team, heroId: ids[Math.floor(i / 2) % ids.length]!, name: `Bot ${i}` });
    w.addBot(h.id);
  }
  const towers: string[] = [];
  let kills = 0;
  // jungle: monster -> camp (refreshed every tick), monsters killed / camps cleared per team
  const monsterCamp = new Map<string, string>();
  const monstersKilled: Record<string, number> = { blue: 0, red: 0 };
  const campsCleared: Record<string, number> = { blue: 0, red: 0 };
  const bossKills: Record<string, number> = { blue: 0, red: 0 };
  const teamOf = (id: string | undefined): string | undefined => {
    if (!id) return undefined;
    const h = w.heroes.get(id);
    if (h) return h.team;
    const s = w.summons.get(id);
    return s ? w.heroes.get(s.ownerId)?.team : undefined;
  };
  let sum = 0;
  let max = 0;
  let maxWarm = 0;
  let slow = 0;
  let visionSum = 0;
  let bigFight = 0;
  const ticks = Math.round((SECONDS * 1000) / TICK_MS);
  for (let t = 0; t < ticks && w.phase === 'playing'; t++) {
    monsterCamp.clear();
    for (const c of w.camps) for (const id of c.alive) monsterCamp.set(id, c.id);
    w.step();
    sum += w.lastStepMs;
    max = Math.max(max, w.lastStepMs);
    if (t >= 100) maxWarm = Math.max(maxWarm, w.lastStepMs);
    if (w.lastStepMs > 5) slow++;
    // most heroes that traded blows with each other within 3 s, around one hero
    if (t % 20 === 0) {
      const hot = [...w.heroes.values()].filter((h) => !h.dead && [...w.heroes.values()].some((o) => w.timeMs - (h.damagedBy.get(o.id) ?? -1e9) <= 3000 || w.timeMs - (o.damagedBy.get(h.id) ?? -1e9) <= 3000));
      for (const h of hot) bigFight = Math.max(bigFight, hot.filter((o) => Math.hypot(o.x - h.x, o.y - h.y) <= 1000).length);
    }
    visionSum += w.lastVisionMs;
    for (const e of w.drainEvents()) {
      if (e.type === 'announce' && e.data.kind === 'towerDestroyed') towers.push(`${(w.timeMs / 60000).toFixed(1)}m ${e.data.targetId}`);
      if (e.type === 'death' && e.data.unitKind === 'hero') kills++;
      if (e.type === 'death' && (e.data.unitKind === 'monster' || e.data.unitKind === 'boss')) {
        const team = teamOf(e.data.killerId);
        if (team) monstersKilled[team]!++;
        const camp = w.camps.find((x) => x.id === monsterCamp.get(e.data.unitId));
        if (team && camp && camp.alive.length === 0) {
          campsCleared[team]!++;
          if (camp.def.kind === 'boss') bossKills[team]!++;
        }
      }
    }
    for (const h of w.heroes.values()) {
      // Leaps (motion.collide === false) fly over walls by design: only check grounded heroes.
      if (!(h.motion && !h.motion.collide) && !isWalkableAt(RIFT_MAP, h.x, h.y)) fail(`${h.id} off walkable ground at ${h.x.toFixed(0)},${h.y.toFixed(0)}`);
      if (h.hp < 0 || h.hp > h.stats.maxHp + 1e-6) fail(`${h.id} hp ${h.hp} out of [0, ${h.stats.maxHp}]`);
    }
    if ((t + 1) % 1200 === 0) {
      let minions = 0;
      for (const n of w.npcs.values()) if (n.kind === 'minion') minions++;
      const hs = [...w.heroes.values()].map((h) => `${h.id}(${h.team[0]} L${h.level} ${h.kills}/${h.deaths} ${w.bots.get(h.id)?.mode ?? ''})`).join(' ');
      console.log(`[sim] ${(w.timeMs / 60000).toFixed(0)}m minions=${minions} ${hs}`);
    }
  }
  console.log(`[sim] ticks=${w.tick} avg=${(sum / Math.max(1, w.tick)).toFixed(3)}ms max=${max.toFixed(2)}ms (after warm-up ${maxWarm.toFixed(2)}ms, ticks > 5ms: ${slow}) hero deaths=${kills} waves=${w.waveCount} vision avg=${((visionSum / Math.max(1, w.tick)) * 1000).toFixed(1)}µs`);
  console.log(`[sim] towers destroyed (${towers.length}): ${towers.join(', ') || 'none'}`);
  console.log(`[sim] phase=${w.phase} winner=${w.winner || '-'}`);
  console.log(`[sim] jungle: camps cleared blue=${campsCleared.blue} red=${campsCleared.red} (boss blue=${bossKills.blue} red=${bossKills.red}), monsters killed blue=${monstersKilled.blue} red=${monstersKilled.red}`);
  for (const p of Object.values(teamPlanners(w))) console.log(`[sim] team calls ${p.team}: ${JSON.stringify(p.stats)} biggest fight=${bigFight}`);
  let stuck = 0;
  let stuckLong = 0;
  for (const b of w.bots.values()) {
    stuck += b.stats.stuck;
    stuckLong += b.stats.stuckLong;
  }
  console.log(`[sim] bots stuck: side-steps=${stuck} long-stuck episodes (>5s without progress)=${stuckLong}`);
  for (const b of w.bots.values()) console.log(`[sim] ${b.heroId} (${w.heroes.get(b.heroId)?.team}) role=${b.role} lane=${b.lane} ${JSON.stringify(b.stats)}`);
  if (failures.length) {
    console.error(`[sim] FAILED (${failures.length} problems):\n - ${failures.join('\n - ')}`);
    process.exit(1);
  }
  console.log('[sim] OK');
  process.exit(0);
}

if (MODE === 'bots') {
  try {
    runServerBots();
  } catch (err) {
    console.error('[sim] crashed:', err);
    process.exit(1);
  }
} else main().catch((err) => {
  console.error('[sim] crashed:', err);
  process.exit(1);
});
