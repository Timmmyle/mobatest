// G2 – real PvP over the network: two browser tabs (fighter vs marksman) in one room.
// Tab A (blue, fighter) walks to tab B (red, marksman) with the keyboard, clicks B's body, B loses HP on both tabs,
// dies and respawns. GD §3 (click enemy body → attack), §4 (damage, respawn 6s + 2s × level).
import { expect, test, type Page } from '@playwright/test';
import { RIFT_MAP } from '@rift/shared';

interface Hero { id: string; team: string; x: number; y: number; hp: number; dead: boolean }
interface Local extends Hero { defId: string; maxHp: number; level: number; respawnAt: number }
type RiftHook = { __rift: { roomId: string; sessionId: string; heroes(): Hero[]; local(): Local | null } };

const VIEW = { width: 1000, height: 700 };
const CAM_Y_OFFSET = -16; // GameScene: camera centres on (hero.x, hero.y - 16)
const BODY_RADIUS = 22; // dev heroes (World DEFAULT_HERO_RADIUS); body box spans y-2r … y+0.35r

const local = (p: Page) => p.evaluate(() => (globalThis as unknown as RiftHook).__rift.local());
const heroes = (p: Page) => p.evaluate(() => (globalThis as unknown as RiftHook).__rift.heroes());

/** Holds WASD so the hero heads for (tx, ty); returns when within `stopDist` or after timeoutMs. */
async function walkTo(p: Page, tx: number, ty: number, stopDist: number, timeoutMs: number, stop?: () => Promise<boolean>): Promise<boolean> {
  const held = new Set<string>();
  const set = async (key: string, on: boolean) => {
    if (on && !held.has(key)) { held.add(key); await p.keyboard.down(key); }
    if (!on && held.has(key)) { held.delete(key); await p.keyboard.up(key); }
  };
  const t0 = Date.now();
  try {
    while (Date.now() - t0 < timeoutMs) {
      const me = await local(p);
      if (!me || me.dead) return false;
      const dx = tx - me.x, dy = ty - me.y;
      const d = Math.hypot(dx, dy);
      if (d <= stopDist || (stop && (await stop()))) return true;
      await set('d', dx / d > 0.38);
      await set('a', dx / d < -0.38);
      await set('s', dy / d > 0.38);
      await set('w', dy / d < -0.38);
      await p.waitForTimeout(40);
    }
    return false;
  } finally {
    for (const k of [...held]) await p.keyboard.up(k);
  }
}

/** Walks along the team's lane waypoints (no pathfinding in the game; lanes avoid walls) until `done()` holds. */
async function walkLane(p: Page, team: 'blue' | 'red', done: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const pts = RIFT_MAP.lanes[0]!.waypoints[team];
  const me0 = (await local(p))!;
  let wp = 0;
  let best = Infinity;
  pts.forEach((pt, i) => { const d = Math.hypot(pt.x - me0.x, pt.y - me0.y); if (d < best) { best = d; wp = i; } });
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await done()) return true;
    const pt = pts[Math.min(wp, pts.length - 1)]!;
    const reached = await walkTo(p, pt.x, pt.y, 90, 1500, done); // short slices so `done` is re-checked
    if (reached) wp++;
  }
  return done();
}

test('fighter walks to a marksman over the network, kills it, it respawns', async ({ browser }) => {
  test.setTimeout(180_000);
  const ctxA = await browser.newContext({ viewport: VIEW });
  const ctxB = await browser.newContext({ viewport: VIEW });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  try {
    await a.goto('/?class=fighter&test=1');
    await b.goto('/?class=marksman&test=1');
    await a.waitForFunction(() => (globalThis as unknown as RiftHook).__rift?.local() != null, null, { timeout: 20_000 });
    await b.waitForFunction(() => (globalThis as unknown as RiftHook).__rift?.local() != null, null, { timeout: 20_000 });
    const idA = await a.evaluate(() => (globalThis as unknown as RiftHook).__rift.local()!.id);
    const idB = await b.evaluate(() => (globalThis as unknown as RiftHook).__rift.local()!.id);
    expect(await a.evaluate(() => (globalThis as unknown as RiftHook).__rift.roomId)).toBe(await b.evaluate(() => (globalThis as unknown as RiftHook).__rift.roomId));
    const la = (await local(a))!, lb = (await local(b))!;
    expect(la.defId).toBe('dev-fighter');
    expect(lb.defId).toBe('dev-marksman');
    expect(la.team).not.toBe(lb.team);
    // GD §5: blue bottom-left, red top-right - the two spawn far apart
    expect(Math.hypot(la.x - lb.x, la.y - lb.y)).toBeGreaterThan(2000);
    const bMax = lb.maxHp;
    expect(bMax).toBe(500); // GD §4 marksman HP 500

    // both walk toward the middle along their own lane so the trip stays short
    const dist = async () => {
      const x = await local(a), y = await local(b);
      return x && y ? Math.hypot(x.x - y.x, x.y - y.y) : Infinity;
    };
    const aWalk = walkLane(a, la.team as 'blue' | 'red', async () => (await dist()) < 380, 70_000);
    const bWalk = walkLane(b, lb.team as 'blue' | 'red', async () => (await dist()) < 380, 70_000);
    expect(await Promise.all([aWalk, bWalk]), 'heroes reached each other').toEqual([true, true]);
    await a.waitForTimeout(800); // camera settles (lerp 0.15)

    // click B's body on A's screen. Camera centres on A (offset -16); body centre is ~radius above the feet.
    const box = (await a.locator('#game canvas').boundingBox())!;
    const clickB = async () => {
      const me = (await local(a))!;
      const foe = (await heroes(a)).find((h: Hero) => h.id === idB)!;
      const sx = box.x + box.width / 2 + (foe.x - me.x);
      const sy = box.y + box.height / 2 + (foe.y - (me.y + CAM_Y_OFFSET)) - BODY_RADIUS;
      await a.mouse.move(sx, sy);
      await a.mouse.down();
      await a.waitForTimeout(250);
      await a.mouse.up();
    };
    await clickB();

    // B's HP drops on B's own tab and on A's tab
    await expect.poll(async () => (await local(b))!.hp, { timeout: 15_000, message: 'B hp drops (tab B)' }).toBeLessThan(bMax);
    await expect
      .poll(async () => (await heroes(a)).find((h: Hero) => h.id === idB)!.hp, { timeout: 5_000, message: 'B hp drops (tab A)' })
      .toBeLessThan(bMax);
    const hpBefore = (await local(b))!.hp;
    await b.waitForTimeout(3000);
    const hpAfter = (await local(b))!.hp;
    expect(hpAfter, 'B keeps losing HP while A holds the lock').toBeLessThan(hpBefore);
    expect(hpAfter).toBeGreaterThanOrEqual(0);

    // kill: re-click if the lock was lost (e.g. camera drift), up to the time limit
    const t0 = Date.now();
    while (Date.now() - t0 < 60_000 && !(await local(b))!.dead) {
      if ((await heroes(a)).find((h: Hero) => h.id === idA && h.hp > 0) === undefined) break;
      await a.waitForTimeout(1000);
      const hpNow = (await local(b))!.hp;
      await a.waitForTimeout(1500);
      if ((await local(b))!.hp >= hpNow && !(await local(b))!.dead) await clickB();
    }
    expect((await local(b))!.dead, 'B died').toBe(true);
    const deadA = (await heroes(a)).find((h: Hero) => h.id === idB)!;
    await expect.poll(async () => (await heroes(a)).find((h: Hero) => h.id === idB)!.dead, { timeout: 3000 }).toBe(true);
    expect(deadA.hp).toBeLessThanOrEqual(0.5);

    // GD §4: respawn 6s + 2s × level (B level 1 → 8 s) at full HP at its own spawn
    const lbDead = (await local(b))!;
    await expect.poll(async () => (await local(b))!.dead, { timeout: 15_000, message: 'B respawns' }).toBe(false);
    const lbNew = (await local(b))!;
    expect(lbNew.hp).toBe(bMax);
    expect(Math.hypot(lbNew.x - lb.x, lbNew.y - lb.y), 'back at spawn').toBeLessThan(150);
    expect(lbDead.respawnAt).toBeGreaterThan(0);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});
