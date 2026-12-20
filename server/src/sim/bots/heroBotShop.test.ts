/*
 * Hero bots (M5 part): shopping at home (class items, boots first, cheapest first, upgrades when full)
 * and recall (B) on low HP when no enemy hero is around.
 */
import { HEROES, ITEMS, ITEM_CLASSES, ITEM_SLOTS, RECALL_MS, RIFT_MAP, START_GOLD, type HeroDef } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { tough } from '../fixtures/skillKit';
import { FOUNTAIN_RADIUS } from '@rift/shared';
import { World } from '../World';

const DEFS = HEROES as Readonly<Record<string, HeroDef>>;
const HERO_IDS = Object.keys(DEFS).sort();

function world() {
  return new World({ map: RIFT_MAP, seed: 21, heroDefs: DEFS, minions: false, campDefs: {} });
}
const run = (w: World, n: number) => {
  for (let i = 0; i < n; i++) {
    w.step();
    w.drainEvents();
  }
};

describe('hero bot – shopping', () => {
  it('buys boots first with the starting gold, only class items, never twice the same', () => {
    for (const id of HERO_IDS) {
      const w = world();
      const h = w.addHero({ id: 'b', team: 'blue', heroId: id });
      w.addBot('b');
      run(w, 3);
      const boots = h.items[0] ? ITEMS[h.items[0]] : undefined;
      expect(boots?.stats.moveSpeed, id).toBeGreaterThan(0);
      expect(h.gold).toBe(START_GOLD - boots!.cost);
    }
  });

  it('with lots of gold: fills the slots cheapest first, then upgrades its cheapest non-boots item', () => {
    const w = world();
    const h = w.addHero({ id: 'b', team: 'blue', heroId: HERO_IDS[0]! });
    const bot = w.addBot('b');
    const wish = bot.wishList(h).map((d) => d.id);
    // exactly enough for the ITEM_SLOTS cheapest wanted items
    h.gold = wish.slice(0, ITEM_SLOTS).reduce((s, id) => s + ITEMS[id]!.cost, 0);
    run(w, 10 * ITEM_SLOTS - 5); // one buy per shopping round (BOT_SHOP_INTERVAL_MS), still at home
    for (const id of h.items) {
      expect(id).not.toBe('');
      expect(ITEM_CLASSES[id]).toContain(h.heroClass);
    }
    expect(new Set(h.items).size).toBe(ITEM_SLOTS);
    expect(h.items).toEqual(wish.slice(0, ITEM_SLOTS));
    const before = [...h.items];
    const home = w.spawnPoint('blue', h.spawnIndex, h.radius); // back in the shop zone
    h.x = home.x;
    h.y = home.y;
    h.gold = 10_000;
    run(w, 20);
    expect(bot.stats.sells).toBeGreaterThan(0);
    expect(h.items).toContain(before[0]); // boots kept
    const costs = (ids: string[]) => ids.reduce((s, id) => s + (ITEMS[id]?.cost ?? 0), 0);
    expect(costs(h.items)).toBeGreaterThan(costs(before));
  });

  it('does not shop away from home', () => {
    const w = world();
    const h = w.addHero({ id: 'b', team: 'blue', heroId: HERO_IDS[0]! });
    const bot = w.addBot('b');
    const mid = quietLanePoint();
    h.x = mid.x;
    h.y = mid.y;
    run(w, 20);
    expect(bot.stats.buys).toBe(0);
    expect(h.items.every((i) => !i)).toBe(true);
  });
});

/**
 * Lane waypoint farthest from every tower (the middle waypoint of a lane may sit on an enemy tower:
 * on the 3-lane map the top lane's middle waypoint is the red outer tower, which would keep shooting).
 */
function quietLanePoint() {
  const towers = RIFT_MAP.towers.map((t) => t.pos);
  let best = RIFT_MAP.lanes[0]!.waypoints.blue[0]!;
  let bestD = -1;
  for (const p of RIFT_MAP.lanes[0]!.waypoints.blue) {
    const d = Math.min(...towers.map((t) => Math.hypot(t.x - p.x, t.y - p.y)));
    if (d > bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

describe('hero bot – recall', () => {
  function lowBot() {
    const w = world();
    const h = w.addHero({ id: 'b', team: 'blue', heroId: HERO_IDS[0]! });
    const bot = w.addBot('b');
    const mid = quietLanePoint();
    run(w, 2);
    h.x = mid.x;
    h.y = mid.y;
    h.hp = h.stats.maxHp * 0.2;
    return { w, h, bot, mid };
  }

  it('low HP and nobody around: recalls instead of walking, lands in the fountain', () => {
    const { w, h, bot, mid } = lowBot();
    run(w, 3);
    expect(bot.mode).toBe('retreat');
    expect(h.recall).not.toBeNull();
    expect(Math.hypot(h.x - mid.x, h.y - mid.y)).toBeLessThan(1);
    run(w, RECALL_MS / 50);
    const f = RIFT_MAP.bases.blue.fountain;
    expect(Math.hypot(h.x - f.x, h.y - f.y)).toBeLessThanOrEqual(FOUNTAIN_RADIUS);
    expect(bot.stats.recalls).toBe(1);
  });

  it('an enemy hero nearby: walks home instead; one showing up mid-channel makes it walk away', () => {
    const { w, h, bot, mid } = lowBot();
    const foe = w.addHero({ id: 'r', team: 'red', heroId: HERO_IDS[1]! });
    tough(foe);
    foe.x = mid.x + 500;
    foe.y = mid.y;
    run(w, 10);
    expect(bot.stats.recalls).toBe(0);
    expect(Math.hypot(h.x - mid.x, h.y - mid.y)).toBeGreaterThan(50);
    // enemy leaves → recall; enemy comes back → channel cancelled by walking
    foe.x = 100;
    foe.y = 100;
    run(w, 40);
    expect(h.recall).not.toBeNull();
    foe.x = h.x + 400;
    foe.y = h.y;
    run(w, 2);
    expect(h.recall).toBeNull();
  });
});
