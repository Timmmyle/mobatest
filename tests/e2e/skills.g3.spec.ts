// G3 – skills over the real network: tab A = Pyra, tab B = Aldric, same room (?test=1 enables F2/F3/F4 + __rift hook).
// GD §3 (1/2/3 skills toward the cursor; hold-to-aim vs quick cast), §4 (skill ranks, ult at level 4, cooldowns),
// §6 (Pyra 1 fireball, Pyra 3 meteor: telegraph, lands after 1 s).
// Teleport: F4 teleports the own hero to the cursor, so we hop in <= ~400 px steps (cursor stays inside the canvas).
import { expect, test, type Page } from '@playwright/test';
import { RIFT_MAP, isWalkableAt } from '@rift/shared';

interface Hero { id: string; team: string; x: number; y: number; hp: number; dead: boolean }
interface Local extends Hero {
  defId: string; maxHp: number; level: number; skillPoints: number; skillRanks: number[]; cooldownEnds: number[];
  statuses: { type: string; endsAt: number }[];
}
type Hook = {
  __rift: {
    heroes(): Hero[]; local(): Local | null; timeMs(): number;
    worldToScreen(x: number, y: number): { x: number; y: number };
    zones(): { skillId: string }[];
  };
};

const VIEW = { width: 1100, height: 760 };
const local = (p: Page) => p.evaluate(() => (globalThis as unknown as Hook).__rift.local());
const heroes = (p: Page) => p.evaluate(() => (globalThis as unknown as Hook).__rift.heroes());
const timeMs = (p: Page) => p.evaluate(() => (globalThis as unknown as Hook).__rift.timeMs());
const toScreen = (p: Page, x: number, y: number) => p.evaluate(([px, py]) => (globalThis as unknown as Hook).__rift.worldToScreen(px!, py!), [x, y]);
const heroOf = async (p: Page, id: string) => (await heroes(p)).find((h) => h.id === id)!;

/** Open spot of the map: lane waypoint farthest from every tower and from both fountains (no tower fire / fountain heal). */
function quietSpot(): { x: number; y: number } {
  let best = { x: 0, y: 0 }, bestD = -1;
  for (const lane of RIFT_MAP.lanes) {
    for (const team of ['blue', 'red'] as const) {
      for (const p of lane.waypoints[team]) {
        const d = Math.min(
          ...RIFT_MAP.towers.map((t) => Math.hypot(t.pos.x - p.x, t.pos.y - p.y)),
          Math.hypot(RIFT_MAP.bases.blue.fountain.x - p.x, RIFT_MAP.bases.blue.fountain.y - p.y),
          Math.hypot(RIFT_MAP.bases.red.fountain.x - p.x, RIFT_MAP.bases.red.fountain.y - p.y),
        );
        if (d > bestD) { bestD = d; best = { x: p.x, y: p.y }; }
      }
    }
  }
  return best;
}

/** Puts the mouse on world point (x,y) as seen by this tab's camera and lets Phaser pick it up. */
async function aimAt(p: Page, x: number, y: number): Promise<void> {
  const s = await toScreen(p, x, y);
  await p.mouse.move(s.x, s.y);
  await p.waitForTimeout(150);
}

/** Hops the own hero toward (tx,ty) with F4 until within `tol`. Returns the final distance. */
async function hopTo(p: Page, tx: number, ty: number, tol = 40): Promise<number> {
  for (let i = 0; i < 30; i++) {
    const me = (await local(p))!;
    const dx = tx - me.x, dy = ty - me.y;
    const d = Math.hypot(dx, dy);
    if (d <= tol) return d;
    const k = Math.min(1, 380 / d);
    await aimAt(p, me.x + dx * k, me.y + dy * k);
    await p.keyboard.press('F4');
    await p.waitForTimeout(450); // server applies + camera glides
  }
  const me = (await local(p))!;
  return Math.hypot(tx - me.x, ty - me.y);
}

test('Pyra (tab A) vs Aldric (tab B): level skill, fireball, meteor telegraph + hit, hold-to-aim', async ({ browser }) => {
  test.setTimeout(150_000);
  const ctxA = await browser.newContext({ viewport: VIEW });
  const ctxB = await browser.newContext({ viewport: VIEW });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const errors: string[] = [];
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(String(e)));
  try {
    await a.goto('/?hero=pyra&test=1');
    await b.goto('/?hero=aldric&test=1');
    for (const p of [a, b]) await p.waitForFunction(() => (globalThis as unknown as Hook).__rift?.local() != null, null, { timeout: 20_000 });
    const la = (await local(a))!, lb = (await local(b))!;
    expect(la.defId).toBe('pyra');
    expect(lb.defId).toBe('aldric');
    expect(la.team).not.toBe(lb.team);
    // GD §4: nothing learned yet at the start of the test (ranks 0), points available
    expect(la.skillRanks).toEqual([0, 0, 0]);
    expect(la.skillPoints).toBeGreaterThan(0);

    // meet at a quiet spot of the map: A on it, B 320 px to the east
    const spot = quietSpot();
    expect(await hopTo(a, spot.x, spot.y), 'A reached the meeting spot').toBeLessThan(60);
    expect(await hopTo(b, spot.x + 320, spot.y), 'B reached the meeting spot').toBeLessThan(60);
    await a.waitForTimeout(800);
    const idA = la.id, idB = lb.id;
    const gap = Math.hypot((await heroOf(a, idB)).x - (await local(a))!.x, (await heroOf(a, idB)).y - (await local(a))!.y);
    expect(gap).toBeGreaterThan(150);
    expect(gap).toBeLessThan(600);

    // before learning: pressing 1 does nothing (GD §4 rank 0 = not learned)
    const bMax = (await local(b))!.maxHp;
    await aimAt(a, (await heroOf(a, idB)).x, (await heroOf(a, idB)).y);
    await a.keyboard.press('Digit1');
    await a.waitForTimeout(600);
    expect((await local(a))!.cooldownEnds[0]).toBeLessThanOrEqual(await timeMs(a));
    expect((await local(b))!.hp).toBe(bMax);

    // Shift+1 levels skill 1; then 1 (quick cast) fires toward the cursor on B
    await a.keyboard.press('Shift+Digit1');
    await expect.poll(async () => (await local(a))!.skillRanks[0], { timeout: 4000, message: 'Shift+1 raises skill 1' }).toBe(1);
    await aimAt(a, (await heroOf(a, idB)).x, (await heroOf(a, idB)).y - 10);
    await a.keyboard.press('Digit1');
    await expect.poll(async () => (await local(a))!.cooldownEnds[0] > (await timeMs(a)), { timeout: 4000, message: 'cooldown started' }).toBe(true);
    await expect.poll(async () => (await local(b))!.hp, { timeout: 5000, message: 'B hp drops (tab B)' }).toBeLessThan(bMax);
    await expect.poll(async () => (await heroOf(a, idB)).hp, { timeout: 5000, message: 'B hp drops (tab A)' }).toBeLessThan(bMax);
    // GD §6 passive: burn lasts 3 s, then B's hp is stable again
    await a.waitForTimeout(3800);
    const hpAfterFireball = (await local(b))!.hp;
    expect(hpAfterFireball).toBeGreaterThan(0);
    await a.waitForTimeout(600);
    expect((await local(b))!.hp, 'burn ended').toBe(hpAfterFireball);

    // ult: F3 = level 10 (dev), Shift+3 learns it, 3 aimed on B → telegraph (no damage for ~1 s), then damage
    await a.keyboard.press('F3');
    await expect.poll(async () => (await local(a))!.level, { timeout: 4000 }).toBe(10);
    await a.keyboard.press('F2'); // reset cooldowns
    await a.keyboard.press('Shift+Digit3');
    await expect.poll(async () => (await local(a))!.skillRanks[2], { timeout: 4000, message: 'Shift+3 raises the ult' }).toBeGreaterThanOrEqual(1);
    const bBefore = (await local(b))!.hp;
    const foe = await heroOf(a, idB);
    await aimAt(a, foe.x, foe.y);
    const tPress = await timeMs(a); // game clock (server time as seen by tab A)
    await a.keyboard.press('Digit3');
    await expect.poll(async () => (await local(a))!.cooldownEnds[2] > (await timeMs(a)), { timeout: 3000, message: 'ult cooldown started' }).toBe(true);
    // sample B's hp against the game clock: it must not drop before ~1 s after the cast (GD §6 telegraph delay)
    let dropAt = -1;
    for (let i = 0; i < 120 && dropAt < 0; i++) {
      const [hp, t] = [(await local(b))!.hp, await timeMs(a)];
      if (hp < bBefore) dropAt = t;
      else await a.waitForTimeout(50);
    }
    expect(dropAt, 'meteor lands').toBeGreaterThan(0);
    expect(dropAt - tPress, 'meteor lands ~1 s after the cast, not instantly').toBeGreaterThanOrEqual(850);
    const meteorDmg = bBefore - (await local(b))!.hp;
    expect(meteorDmg, 'very large damage vs skill 1').toBeGreaterThan(150);
    await expect.poll(async () => (await heroOf(a, idB)).hp, { timeout: 3000 }).toBeLessThan(bBefore);

    // hold-to-aim: F1 toggles; holding 1 casts nothing until released
    await a.keyboard.press('F1');
    await a.keyboard.press('F2');
    await a.waitForTimeout(500);
    expect((await local(a))!.cooldownEnds[0]).toBeLessThanOrEqual(await timeMs(a));
    // wait for the burn to end so the next drop is attributable to the new fireball
    await a.waitForTimeout(3500);
    const hpHold = (await local(b))!.hp;
    expect(hpHold).toBeGreaterThan(0);
    const foe2 = await heroOf(a, idB);
    await a.keyboard.down('Digit1');
    await aimAt(a, foe2.x, foe2.y - 10);
    await a.waitForTimeout(400);
    expect((await local(a))!.cooldownEnds[0], 'no cast while the key is held').toBeLessThanOrEqual(await timeMs(a));
    expect((await local(b))!.hp).toBe(hpHold);
    await a.keyboard.up('Digit1');
    await expect.poll(async () => (await local(a))!.cooldownEnds[0] > (await timeMs(a)), { timeout: 4000, message: 'cast on release' }).toBe(true);
    await expect.poll(async () => (await local(b))!.hp, { timeout: 5000, message: 'hold-to-aim fireball hits B' }).toBeLessThan(hpHold);

    expect(errors, 'no uncaught page errors').toEqual([]);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

// ── attack lock rule (GD §3 "Luật khóa mục tiêu đánh thường"): click once, target walks out of range → fight is over ──
test('single click lock: target walks away by keyboard → HP stops dropping, coming back is not attacked again', async ({ browser }) => {
  test.setTimeout(120_000);
  const ctxA = await browser.newContext({ viewport: VIEW });
  const ctxB = await browser.newContext({ viewport: VIEW });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  try {
    await a.goto('/?class=tank&test=1'); // melee, range 125
    await b.goto('/?class=assassin&test=1');
    for (const p of [a, b]) await p.waitForFunction(() => (globalThis as unknown as Hook).__rift?.local() != null, null, { timeout: 20_000 });
    // __rift only updates while the page renders: the game clock must be running on both tabs
    for (const p of [a, b]) {
      const t0 = await timeMs(p);
      await p.waitForTimeout(500);
      expect(await timeMs(p), 'game clock advances (tab in foreground)').toBeGreaterThan(t0);
    }
    const idB = (await local(b))!.id;
    const spot = quietSpot();
    expect(await hopTo(a, spot.x, spot.y)).toBeLessThan(60);
    // B 300 px away from A, in a direction with 450 px of open floor behind it
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const open = (x: number, y: number, dx: number, dy: number) =>
      [0, 150, 300, 450, 600, 750].every((k) => isWalkableAt(RIFT_MAP, x + dx * k, y + dy * k));
    const dir = dirs.find(([dx, dy]) => open(spot.x + dx! * 300, spot.y + dy! * 300, dx!, dy!))!;
    expect(dir, 'open floor around the meeting spot').toBeTruthy();
    const [dx, dy] = dir as [number, number];
    expect(await hopTo(b, spot.x + dx * 300, spot.y + dy * 300)).toBeLessThan(60);
    await a.waitForTimeout(800);

    const bMax = (await local(b))!.maxHp;
    const click = async () => {
      const foe = await heroOf(a, idB);
      const s = await toScreen(a, foe.x, foe.y - 22);
      await a.mouse.move(s.x, s.y);
      await a.waitForTimeout(150);
      await a.mouse.down();
      await a.waitForTimeout(60); // one click, not a held button
      await a.mouse.up();
    };
    await click();
    await expect.poll(async () => (await local(b))!.hp, { timeout: 10_000, message: 'A walks up and hits B (chase)' }).toBeLessThan(bMax);

    // B walks away along `dir` for ~1.2 s (assassin 350 px/s) → out of A's 125 px range
    const key = dx > 0 ? 'd' : dx < 0 ? 'a' : dy > 0 ? 's' : 'w';
    await b.keyboard.down(key);
    await b.waitForTimeout(1300);
    await b.keyboard.up(key);
    const mine = (await local(a))!, theirs = (await heroOf(a, idB));
    expect(Math.hypot(mine.x - theirs.x, mine.y - theirs.y), 'B is far from A now').toBeGreaterThan(300);
    await b.waitForTimeout(700); // let an in-flight hit land (melee: at most one)
    const hpAway = (await local(b))!.hp;
    await b.waitForTimeout(2500);
    expect((await local(b))!.hp, 'B loses no HP while far away').toBe(hpAway);

    // B walks back next to A (A did not click again): no attacks
    const back = key === 'd' ? 'a' : key === 'a' ? 'd' : key === 's' ? 'w' : 's';
    await b.keyboard.down(back);
    for (let i = 0; i < 40; i++) {
      const me2 = (await local(a))!, he = await heroOf(a, idB);
      if (Math.hypot(me2.x - he.x, me2.y - he.y) < 90) break;
      await b.waitForTimeout(100);
    }
    await b.keyboard.up(back);
    const hpBack = (await local(b))!.hp;
    await b.waitForTimeout(3000);
    expect((await local(b))!.hp, 'returning B is not attacked without a new click').toBe(hpBack);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

// ── default hero: no ?hero / ?class → server assigns a real hero (has skills), Shift+1 levels skill 1 ──
test('plain URL (no params): gets a real hero and Shift+1 learns skill 1', async ({ browser }) => {
  test.setTimeout(60_000);
  const ctx = await browser.newContext({ viewport: VIEW });
  const p = await ctx.newPage();
  try {
    await p.goto('/?menu=0'); // dev server: __rift hook is on in DEV builds
    await p.waitForFunction(() => (globalThis as unknown as Hook).__rift?.local() != null, null, { timeout: 20_000 });
    const t0 = await timeMs(p);
    await p.waitForTimeout(500);
    expect(await timeMs(p), 'game clock advances').toBeGreaterThan(t0);
    const l0 = (await local(p))!;
    expect(['aldric', 'elara', 'pyra'], 'default hero is a real HeroDef, not dev-*').toContain(l0.defId);
    expect(l0.skillRanks).toEqual([0, 0, 0]);
    await p.keyboard.press('Shift+Digit1');
    await expect.poll(async () => (await local(p))!.skillRanks[0], { timeout: 4000, message: 'Shift+1 learns skill 1' }).toBe(1);
    await p.keyboard.press('Control+Digit2'); // Ctrl+2 also accepted (GD §3 / SkillInput)
    await expect.poll(async () => (await local(p))!.skillRanks[1], { timeout: 4000 }).toBe(1);
  } finally {
    await ctx.close();
  }
});
