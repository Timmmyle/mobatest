/*
 * Captures landing-page hero art from the real game: a portrait of every hero and a short animation strip of each
 * of its 3 skills, cast at a target dummy. Output (served by Vite / Vercel as static files):
 *   client/public/heroes/<heroId>/portrait.png
 *   client/public/heroes/<heroId>/skill<1|2|3>.jpg   (HERO_ART.frames frames side by side, frameW x frameH each)
 * Sizes live in client/src/heroArt.ts (shared with the landing page that plays the strips back).
 *
 * Needs the dev server (npm run dev: dev commands F2/F3/F4 and the __rift test hook are only on in dev).
 *   npx tsx tools/capture/heroCards.ts [--url http://localhost:5173] [--heroes pyra,kage]
 * Re-run it whenever hero visuals or skill effects change.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { HEROES } from '@rift/shared';
import { HERO_ART } from '../../client/src/heroArt';

const FRAMES = HERO_ART.frames;
const FRAME_GAP_MS = HERO_ART.frameMs;
const PORTRAIT = HERO_ART.portrait;
/** Screen area captured per frame (game px); scaled down to frameW x frameH in the strip to keep files small. */
const CLIP_W = 480;
const CLIP_H = 270;
const JPEG_QUALITY = 0.68;
const DUMMY_HERO = 'gorrum';
/**
 * Open ground away from lanes (no minions walk through) on RIFT_MAP. The dummy stands west of the caster so skills
 * fly away from the nearby jungle camps (camp-normal-b-w is 336 px east, the blue buff 240 px south).
 * Found by scanning the tile grid; update it if the map changes.
 */
const SPOT: Pos = { x: 984, y: 1944 };
const DUMMY_OFFSET = -230; // px along x from the caster (negative = west)
const VIEW = { width: 1100, height: 760 };

interface Pos { x: number; y: number }
interface Local extends Pos { id: string; team: string; dead: boolean; level: number; skillRanks: number[]; skillPoints: number }
type Hook = {
  __rift: {
    local(): Local | null;
    heroes(): (Pos & { id: string; dead: boolean })[];
    worldToScreen(x: number, y: number): Pos;
  };
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const BASE = arg('url') ?? 'http://localhost:5173';
const ONLY = arg('heroes')?.split(',').map((s) => s.trim()).filter(Boolean);
const OUT = resolve(import.meta.dirname, '../../client/public/heroes');

const local = (p: Page) => p.evaluate(() => (globalThis as unknown as Hook).__rift.local());
const heroes = (p: Page) => p.evaluate(() => (globalThis as unknown as Hook).__rift.heroes());
const toScreen = (p: Page, at: Pos) => p.evaluate(([x, y]) => (globalThis as unknown as Hook).__rift.worldToScreen(x!, y!), [at.x, at.y]);

async function aimAt(p: Page, at: Pos): Promise<void> {
  const s = await toScreen(p, at);
  await p.mouse.move(s.x, s.y);
  await p.waitForTimeout(120);
}

/** F4 (dev) teleports to the cursor: hop toward the target in short steps. */
async function hopTo(p: Page, to: Pos, tol = 30): Promise<void> {
  for (let i = 0; i < 30; i++) {
    const me = await local(p);
    if (!me || me.dead) {
      await p.waitForTimeout(500);
      continue;
    }
    const d = Math.hypot(to.x - me.x, to.y - me.y);
    if (d <= tol) return;
    const k = Math.min(1, 380 / d);
    await aimAt(p, { x: me.x + (to.x - me.x) * k, y: me.y + (to.y - me.y) * k });
    await p.keyboard.press('F4');
    await p.waitForTimeout(400);
  }
}

/** Joins as `heroId` on `team` (the dummy is blue, casters red, so unit-target skills have a valid enemy). */
async function openHero(browser: Browser, heroId: string, team: 'blue' | 'red'): Promise<Page> {
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?hero=${heroId}&team=${team}&test=1`);
  await page.waitForFunction(() => (globalThis as unknown as Hook).__rift?.local() != null, null, { timeout: 30_000 });
  const got = (await local(page))!.team;
  if (got !== team) {
    await ctx.close();
    throw new Error(`joined team ${got}, wanted ${team} (server balanced the teams; is the room full?)`);
  }
  await page.keyboard.press('F3'); // level 10
  await page.waitForFunction(() => ((globalThis as unknown as Hook).__rift.local()?.level ?? 0) >= 10, null, { timeout: 5000 });
  return page;
}

/** Joins frames (JPEG buffers) into one horizontal strip with a canvas in the browser. */
async function makeStrip(page: Page, frames: Buffer[]): Promise<Buffer> {
  const urls = frames.map((b) => `data:image/jpeg;base64,${b.toString('base64')}`);
  const dataUrl = await page.evaluate(
    async ([list, w, h, q]) => {
      const canvas = document.createElement('canvas');
      canvas.width = (w as number) * (list as string[]).length;
      canvas.height = h as number;
      const ctx = canvas.getContext('2d')!;
      for (const [i, src] of (list as string[]).entries()) {
        const img = new Image();
        img.src = src;
        await img.decode();
        ctx.drawImage(img, i * (w as number), 0, w as number, h as number);
      }
      return canvas.toDataURL('image/jpeg', q as number);
    },
    [urls, HERO_ART.frameW, HERO_ART.frameH, JPEG_QUALITY] as const,
  );
  return Buffer.from(dataUrl.split(',')[1]!, 'base64');
}

async function captureHero(browser: Browser, dummy: Page, heroId: string): Promise<void> {
  const spot = SPOT;
  const dir = join(OUT, heroId);
  mkdirSync(dir, { recursive: true });
  const page = await openHero(browser, heroId, 'red');
  try {
    // learn every skill once (ult needs level >= 4, F3 gave level 10)
    for (const k of ['Shift+Digit3', 'Shift+Digit1', 'Shift+Digit2']) {
      await page.keyboard.press(k);
      await page.waitForTimeout(250);
    }
    const target = { x: spot.x + DUMMY_OFFSET, y: spot.y };
    await hopTo(page, spot);
    await hopTo(dummy, target);
    await page.mouse.move(5, 5); // cursor off the hero for the portrait
    await page.waitForTimeout(900); // camera glide

    const me = (await local(page))!;
    const c = await toScreen(page, me);
    await page.screenshot({
      path: join(dir, 'portrait.png'),
      clip: { x: c.x - PORTRAIT / 2, y: c.y - PORTRAIT / 2 - 6, width: PORTRAIT, height: PORTRAIT },
    });

    for (const slot of [1, 2, 3]) {
      await page.keyboard.press('F2'); // cooldowns ready
      await hopTo(page, spot);
      const foe = (await heroes(page)).find((h) => h.id === (dummyId ?? ''));
      if (!foe || foe.dead || Math.hypot(foe.x - target.x, foe.y - target.y) > 40) {
        await hopTo(dummy, target);
        await page.waitForTimeout(500);
      }
      await page.waitForTimeout(700); // camera settles, previous effects fade
      const a = (await local(page))!;
      const sa = await toScreen(page, a);
      const clip = {
        // caster near the right edge, dummy toward the left (DUMMY_OFFSET < 0)
        x: Math.round(DUMMY_OFFSET < 0 ? sa.x - (CLIP_W - 150) : sa.x - 150),
        y: Math.round(sa.y - CLIP_H / 2 - 10),
        width: CLIP_W,
        height: CLIP_H,
      };
      await aimAt(page, { x: a.x + DUMMY_OFFSET, y: a.y });
      await page.keyboard.press(`Digit${slot}`);
      const frames: Buffer[] = [];
      for (let i = 0; i < FRAMES; i++) {
        const t0 = Date.now();
        frames.push(await page.screenshot({ clip, type: 'jpeg', quality: 85 }));
        await page.waitForTimeout(Math.max(0, FRAME_GAP_MS - (Date.now() - t0)));
      }
      writeFileSync(join(dir, `skill${slot}.jpg`), await makeStrip(page, frames));
    }
    console.log(`  ${heroId}: ok`);
  } finally {
    await page.context().close();
  }
}

let dummyId: string | undefined;

async function main(): Promise<void> {
  const ids = (ONLY ?? Object.keys(HEROES)).filter((id) => HEROES[id]);
  console.log(`Capturing ${ids.length} heroes from ${BASE} into ${OUT}`);
  const browser = await chromium.launch();
  try {
    const dummy = await openHero(browser, DUMMY_HERO, 'blue');
    dummyId = (await local(dummy))!.id;
    for (const id of ids) {
      try {
        await captureHero(browser, dummy, id);
      } catch (err) {
        console.error(`  ${id}: FAILED ${String(err)}`);
        process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
  }
}

await main();
