import { expect, test } from '@playwright/test';
import { Client, type Room } from '@colyseus/sdk';
import { ROOM_MATCH } from '@rift/shared';

// No client hook (e.g. window.__rift) exposes hero positions yet, so an observer bot client
// joins the same room and reads authoritative positions; tab B is additionally checked by screenshot.

function heroes(room: Room): Map<string, { x: number; y: number; name: string }> {
  const out = new Map<string, { x: number; y: number; name: string }>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (room.state as any).heroes?.forEach((h: any, id: string) => out.set(id, { x: h.x, y: h.y, name: h.name }));
  return out;
}

test('two tabs share a room; holding D in tab A moves A\'s hero and tab B sees it', async ({ browser }) => {
  test.setTimeout(45_000);
  const ctxA = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const ctxB = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const bot = new Client('ws://localhost:2567');
  let obs: Room | undefined;
  try {
    await a.goto('/?menu=0');
    await b.goto('/?menu=0');
    await expect(a.getByTestId('net-status')).toContainText('Connected to room', { timeout: 15_000 });
    await expect(b.getByTestId('net-status')).toContainText('Connected to room', { timeout: 15_000 });
    const roomA = (await a.getByTestId('net-status').textContent())!.match(/room (\S+)/)![1];
    const roomB = (await b.getByTestId('net-status').textContent())!.match(/room (\S+)/)![1];
    expect(roomA).toBe(roomB); // same room

    obs = await bot.joinById(roomA!, { name: 'observer' });
    await expect.poll(() => heroes(obs!).size, { timeout: 5_000 }).toBeGreaterThanOrEqual(3);

    const before = new Map([...heroes(obs)].map(([k, v]) => [k, { ...v }]));
    const shotBefore = await b.locator('#game canvas').screenshot();

    await a.locator('#game canvas').click({ position: { x: 500, y: 350 } }); // focus tab A (left click may be an attack later; fine in M1)
    await a.keyboard.down('d');
    await a.waitForTimeout(1000);
    await a.keyboard.up('d');
    await b.waitForTimeout(500);

    const after = heroes(obs);
    const moved = [...after].filter(([id, h]) => id !== `hero_${obs!.sessionId}` && h.x - before.get(id)!.x > 100);
    // GD §3: fighter speed 340 px/s -> ~340px after 1 s (input latency makes it a bit less)
    expect(moved.length, 'exactly one tab hero moved right').toBe(1);
    const dx = moved[0]![1].x - before.get(moved[0]![0])!.x;
    expect(dx).toBeGreaterThan(150);
    expect(dx).toBeLessThan(420);
    const dy = Math.abs(moved[0]![1].y - before.get(moved[0]![0])!.y);
    expect(dy).toBeLessThan(5);

    const shotAfter = await b.locator('#game canvas').screenshot();
    expect(Buffer.compare(shotBefore, shotAfter), 'tab B canvas changed').not.toBe(0);
  } finally {
    await obs?.leave().catch(() => {});
    await ctxA.close();
    await ctxB.close();
  }
});
