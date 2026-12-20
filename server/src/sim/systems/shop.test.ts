/*
 * Shop (M5): buy / sell rules, item stats in the stats pipeline, item passives (hooks, statMods),
 * lifesteal.
 */
import { ITEMS, ITEM_SLOTS, MAX_CDR, SELL_REFUND_RATIO, START_GOLD, mitigate } from '@rift/shared';
import { describe, expect, it } from 'vitest';
import { ofType, put, tough } from '../fixtures/skillKit';
import { TEST_MAP, tileCenter } from '../fixtures/testMap';
import type { SimEvent, SimHero } from '../types';
import { World } from '../World';

const FIELD = tileCenter(10, 5); // open ground, far from both bases

function mk() {
  const w = new World({ map: TEST_MAP, seed: 4 });
  const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'fighter' });
  const events: SimEvent[] = [];
  const run = (n = 1) => {
    for (let i = 0; i < n; i++) {
      w.step();
      events.push(...w.drainEvents());
    }
  };
  const buy = (h: SimHero, itemId: string) => {
    expect(w.enqueueBuy(h.id, { itemId })).toBe('ok');
    run();
  };
  const sell = (h: SimHero, slot: number) => {
    expect(w.enqueueSell(h.id, { slot })).toBe('ok');
    run();
  };
  const shop = () => ofType(events, 'shop').map((e) => e.data);
  return { w, a, events, run, buy, sell, shop };
}

describe('shop – buy / sell', () => {
  it('buys at home: gold spent, item in the first free slot, stats added next tick', () => {
    const { a, buy, run, shop } = mk();
    const speed = a.stats.moveSpeed;
    buy(a, 'gio_toc_hai');
    expect(a.items).toEqual(['gio_toc_hai', ...Array.from({ length: ITEM_SLOTS - 1 }, () => '')]);
    expect(a.gold).toBe(START_GOLD - ITEMS.gio_toc_hai!.cost);
    expect(shop()).toEqual([
      expect.objectContaining({ heroId: 'a', action: 'buy', ok: true, itemId: 'gio_toc_hai', slot: 0, gold: a.gold }),
    ]);
    run();
    expect(a.stats.moveSpeed).toBeCloseTo(speed + 35, 6);
  });

  it('refuses: not enough gold, outside the shop zone, unknown item, bad payloads', () => {
    const { w, a, buy, shop } = mk();
    buy(a, 'khien_thanh_tri'); // 2600 > 500
    expect(a.items.every((i) => i === '')).toBe(true);
    expect(a.gold).toBe(START_GOLD);
    a.gold = 10_000;
    put(a, FIELD.x, FIELD.y);
    buy(a, 'tim_da_co');
    buy(a, 'nope');
    expect(shop().map((e) => [e.ok, e.reason])).toEqual([
      [false, 'gold'],
      [false, 'range'],
      [false, 'unknownItem'],
    ]);
    expect(a.items.every((i) => i === '')).toBe(true);
    expect(w.enqueueBuy('a', {})).toBe('invalid');
    expect(w.enqueueSell('a', { slot: ITEM_SLOTS })).toBe('invalid');
    expect(w.enqueueSell('a', { slot: 1.5 })).toBe('invalid');
  });

  it('a dead hero may shop anywhere (TBD: LoL style)', () => {
    const { a, buy } = mk();
    put(a, FIELD.x, FIELD.y);
    a.dead = true;
    a.respawnAt = 1e9;
    buy(a, 'gio_toc_hai');
    expect(a.items[0]).toBe('gio_toc_hai');
  });

  it('ITEM_SLOTS slots max; items without passive may be doubled, items with a passive may not', () => {
    const { a, buy, shop } = mk();
    a.gold = 20_000;
    buy(a, 'cung_bao_toc');
    buy(a, 'cung_bao_toc');
    expect(shop()[1]).toEqual(expect.objectContaining({ ok: false, reason: 'duplicate' }));
    const fill = ITEM_SLOTS - 1;
    for (let i = 0; i < fill; i++) buy(a, 'tim_da_co');
    buy(a, 'giap_da_ham');
    expect(a.items).toEqual(['cung_bao_toc', ...Array.from({ length: fill }, () => 'tim_da_co')]);
    expect(shop()[2 + fill]).toEqual(expect.objectContaining({ ok: false, reason: 'slots' }));
    expect(a.gold).toBe(20_000 - ITEMS.cung_bao_toc!.cost - fill * ITEMS.tim_da_co!.cost);
  });

  it('sells for cost × SELL_REFUND_RATIO, frees the slot, removes stats and passive hooks', () => {
    const { a, buy, sell, run, events, shop } = mk();
    a.gold = 5000;
    const hp0 = a.stats.maxHp;
    buy(a, 'khien_thanh_tri');
    run();
    expect(a.stats.maxHp).toBe(hp0 + 400);
    expect(a.hooks.some((h) => h.sourceId === 'item:khien_thanh_tri')).toBe(true);
    const gold = a.gold;
    sell(a, 0);
    run();
    expect(a.items[0]).toBe('');
    expect(a.gold).toBe(gold + Math.floor(ITEMS.khien_thanh_tri!.cost * SELL_REFUND_RATIO));
    expect(a.stats.maxHp).toBe(hp0);
    expect(a.hp).toBeLessThanOrEqual(a.stats.maxHp);
    expect(a.hooks.some((h) => h.sourceId === 'item:khien_thanh_tri')).toBe(false);
    expect(ofType(events, 'gold').some((e) => e.data.reason === 'sell' && e.onlyTo === 'a')).toBe(true);
    sell(a, 0); // empty slot
    expect(shop().at(-1)).toEqual(expect.objectContaining({ action: 'sell', ok: false, reason: 'emptySlot' }));
    // re-buying the passive item after selling it is fine
    buy(a, 'khien_thanh_tri');
    expect(a.items[0]).toBe('khien_thanh_tri');
  });

  it('shop events go only to the buyer', () => {
    const { a, buy, events } = mk();
    buy(a, 'gio_toc_hai');
    expect(ofType(events, 'shop').every((e) => e.onlyTo === 'a')).toBe(true);
  });
});

describe('shop – item stats', () => {
  it('stats are flat, item passive statMods are pct after flat; attack speed is a % of base', () => {
    const { a, buy, run } = mk();
    a.gold = 10_000;
    const base = { ...a.stats };
    buy(a, 'truong_tinh_van'); // +70 ap, +10% cdr, passive +15% ap
    buy(a, 'cung_bao_toc'); // +35 ad, +35% attack speed
    run();
    expect(a.stats.ap).toBeCloseTo((base.ap + 70) * 1.15, 6);
    expect(a.stats.ad).toBeCloseTo(base.ad + 35, 6);
    expect(a.stats.attackSpeed).toBeCloseTo(base.attackSpeed * 1.35, 6);
    expect(a.stats.cdr).toBeCloseTo(0.1, 6);
  });

  it('cdr from items is capped at MAX_CDR', () => {
    const { a, buy, run } = mk();
    a.gold = 10_000;
    for (let i = 0; i < 3; i++) buy(a, 'nhan_thoi_khac'); // 3 × 15% = 45%
    run();
    expect(a.items.filter((i) => i === 'nhan_thoi_khac')).toHaveLength(3);
    expect(a.stats.cdr).toBe(MAX_CDR);
  });
});

describe('shop – item passives', () => {
  function duel() {
    const t = mk();
    const b = t.w.addHero({ id: 'b', team: 'red', heroClass: 'fighter' });
    tough(b);
    put(b, FIELD.x + 60, FIELD.y);
    return { ...t, b };
  }

  it('Cung Bão Tốc: every basic hit deals +25 magic damage (onBasicHit damage effect)', () => {
    const { w, a, b, buy, run, events } = duel();
    tough(a);
    a.gold = 5000;
    buy(a, 'cung_bao_toc');
    put(a, FIELD.x, FIELD.y);
    w.enqueueAttack('a', { targetId: 'b' });
    run(60); // 3 s
    const hits = ofType(events, 'damage').filter((e) => e.data.sourceId === 'a' && e.data.targetId === 'b');
    const basics = hits.filter((e) => e.data.source === 'basic');
    const magic = hits.filter((e) => e.data.damageType === 'magic');
    expect(basics.length).toBeGreaterThanOrEqual(2);
    expect(magic.length).toBe(basics.length);
    for (const e of magic) expect(e.data.amount).toBeCloseTo(mitigate(25, b.stats.mr), 6);
  });

  it('Khiên Thành Trì: below 30% HP a hit grants a 15% max-HP shield, once per 60 s', () => {
    const { w, a, buy, run } = duel();
    a.gold = 5000;
    buy(a, 'khien_thanh_tri');
    run();
    put(a, FIELD.x, FIELD.y);
    const hit = () => w.queueDamage({ sourceId: 'b', targetId: 'a', amount: 10, damageType: 'true', isBasicAttack: false });
    hit();
    run();
    expect(a.shields.some((s) => s.key === 'khien_thanh_tri')).toBe(false); // full HP: nothing
    a.hp = a.stats.maxHp * 0.2;
    hit();
    run();
    const sh = a.shields.find((s) => s.key === 'khien_thanh_tri');
    expect(sh?.amount).toBeCloseTo(a.stats.maxHp * 0.15, 6);
    a.shields = [];
    hit();
    run();
    expect(a.shields).toHaveLength(0); // internal cooldown
    run(Math.ceil(60_000 / 50));
    a.hp = a.stats.maxHp * 0.2;
    hit();
    run();
    expect(a.shields.some((s) => s.key === 'khien_thanh_tri')).toBe(true);
  });

  it('Răng Huyết Ma: lifesteal heals a share of basic-attack damage', () => {
    const w = new World({ map: TEST_MAP, seed: 4 });
    const a = w.addHero({ id: 'a', team: 'blue', heroClass: 'assassin' }); // no healing class trait
    const b = w.addHero({ id: 'b', team: 'red', heroClass: 'fighter' });
    tough(b);
    a.gold = 5000;
    w.enqueueBuy('a', { itemId: 'rang_huyet_ma' });
    w.step();
    w.step();
    put(a, FIELD.x, FIELD.y);
    put(b, FIELD.x + 60, FIELD.y);
    a.hp = a.stats.maxHp / 2;
    w.drainEvents();
    w.enqueueAttack('a', { targetId: 'b' });
    let dealt = 0;
    let healed = 0;
    for (let i = 0; i < 40; i++) {
      w.step();
      for (const e of w.drainEvents()) {
        if (e.type === 'damage' && e.data.sourceId === 'a') dealt += e.data.amount;
        if (e.type === 'heal' && e.data.targetId === 'a') healed += e.data.amount;
      }
    }
    expect(dealt).toBeGreaterThan(0);
    expect(healed).toBeCloseTo(dealt * 0.12, 0);
  });
});
