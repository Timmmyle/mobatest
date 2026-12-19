/*
 * Bots with the next hero batch mechanics (fixtures/nextHeroes.ts): live-aim channels, taunt, zones,
 * spear + dash. Bots must use them without getting stuck (channel / taunt end, bots keep playing).
 */
import { describe, expect, it } from 'vitest';
import { RIFT_MAP, TICK_MS, type HeroDef } from '@rift/shared';
import { ROW_Y, harness, heroDef, put } from '../fixtures/skillKit';
import { GORRUM_P, NGUYETCO, RAGNA, REX, THIETNGUU, VESK } from '../fixtures/nextHeroes';
import { hasStatus } from '../units';
import { World } from '../World';

describe('bots and the new mechanics', () => {
  it('a bot channeling a live-aim ult (Rex 3) keeps the cursor on the nearest enemy hero', () => {
    const h = harness(REX);
    h.w.addBot('a');
    h.a.cooldownEnds = [1e9, 1e9, 0]; // only the ult is available
    let channelTicks = 0;
    let run = 0;
    let longest = 0;
    let followed = false;
    for (let i = 0; i < 100; i++) {
      run = h.a.channel ? run + 1 : 0;
      longest = Math.max(longest, run);
      if (h.a.channel) {
        channelTicks++;
        if (channelTicks === 10) put(h.b, h.a.x + 10, ROW_Y + 300); // b moves below Rex
        if (channelTicks === 14) {
          const d = h.a.channel.ctx.dir;
          followed = d.y > 0.9;
        }
      }
      h.run(1);
    }
    expect(channelTicks).toBeGreaterThan(50);
    // the fixture ult has no cooldown: the bot re-casts it, but each channel ends after 3 s
    expect(longest).toBeLessThanOrEqual(3000 / TICK_MS + 1);
    expect(followed).toBe(true);
    expect(h.events.some((e) => e.type === 'damage' && e.data.sourceId === 'a' && e.data.targetId === 'b' && e.data.source === 'skill')).toBe(true);
  });

  it('a taunted bot attacks the taunter, then resumes on its own when the taunt ends', () => {
    const h = harness(THIETNGUU, RAGNA);
    put(h.b, 600);
    h.b.skillRanks = [1, 1, 1];
    h.w.addBot('b');
    h.cast(h.a, 1, { x: 2000, y: ROW_Y });
    expect(hasStatus(h.b, 'taunt')).toBe(true);
    h.run(1);
    expect(h.b.attackTargetId).toBe('a');
    h.run(30);
    expect(hasStatus(h.b, 'taunt')).toBe(false);
    const casts = h.w.bots.get('b')!.stats.casts;
    h.run(60);
    expect(h.w.bots.get('b')!.stats.casts).toBeGreaterThan(casts);
  });

  it('3v3 bots with the fixture heroes play 2 minutes: everyone casts, nobody stays stuck', { timeout: 60_000 }, () => {
    const gorrum = heroDef('gorrum', { heroClass: 'tank', passive: { hooks: [GORRUM_P] } });
    const defs: Record<string, HeroDef> = { thietnguu: THIETNGUU, ragna: RAGNA, vesk: VESK, nguyetco: NGUYETCO, rex: REX, gorrum };
    const w = new World({ map: RIFT_MAP, seed: 5, heroDefs: defs });
    const picks: [string, 'blue' | 'red'][] = [
      ['thietnguu', 'blue'],
      ['ragna', 'blue'],
      ['rex', 'blue'],
      ['gorrum', 'red'],
      ['vesk', 'red'],
      ['nguyetco', 'red'],
    ];
    for (const [id, team] of picks) {
      w.addHero({ id, team, heroId: id });
      w.addBot(id);
    }
    const longestChannel = new Map<string, number>();
    const channelSince = new Map<string, number>();
    const moved = new Map<string, number>();
    const last = new Map<string, { x: number; y: number }>();
    const ticks = (120 * 1000) / TICK_MS;
    for (let i = 0; i < ticks; i++) {
      w.step();
      w.drainEvents();
      for (const hero of w.heroes.values()) {
        if (hero.channel) {
          const since = channelSince.get(hero.id) ?? w.timeMs;
          channelSince.set(hero.id, since);
          longestChannel.set(hero.id, Math.max(longestChannel.get(hero.id) ?? 0, w.timeMs - since));
        } else channelSince.delete(hero.id);
        if (i >= ticks / 2) {
          const p = last.get(hero.id);
          if (p && !hero.dead) moved.set(hero.id, (moved.get(hero.id) ?? 0) + Math.hypot(hero.x - p.x, hero.y - p.y));
        }
        last.set(hero.id, { x: hero.x, y: hero.y });
      }
    }
    for (const [id] of picks) {
      expect(w.bots.get(id)!.stats.casts, id).toBeGreaterThan(0);
      expect(longestChannel.get(id) ?? 0, id).toBeLessThanOrEqual(3000 + TICK_MS);
      expect(moved.get(id) ?? 0, id).toBeGreaterThan(500);
    }
  });
});
