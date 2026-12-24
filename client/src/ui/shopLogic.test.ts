import { describe, expect, it } from 'vitest';
import { ITEMS, ITEM_SLOTS, RIFT_MAP } from '@rift/shared';
import { buyBlock, inShopZone, itemStatLines, parseIcon, sellValue, shopFailText, suitsClass, usedSlots } from './shopLogic';

const empty = (): string[] => Array.from({ length: ITEM_SLOTS }, () => '');
const ok = { gold: 5000, items: empty(), inShop: true, dead: false };

describe('buyBlock', () => {
  it('allows a buy at home with gold and a free slot', () => {
    expect(buyBlock('kiem_han_thach', ok)).toBeNull();
  });
  it('refuses unknown items', () => {
    expect(buyBlock('nope', ok)).toBe('unknownItem');
  });
  it('refuses away from the shop, but not while dead', () => {
    expect(buyBlock('kiem_han_thach', { ...ok, inShop: false })).toBe('range');
    expect(buyBlock('kiem_han_thach', { ...ok, inShop: false, dead: true })).toBeNull();
  });
  it('refuses when gold is short', () => {
    expect(buyBlock('kiem_han_thach', { ...ok, gold: ITEMS.kiem_han_thach!.cost - 1 })).toBe('gold');
    expect(buyBlock('kiem_han_thach', { ...ok, gold: ITEMS.kiem_han_thach!.cost })).toBeNull();
  });
  it('practice room: no zone and no price, the slot rules stay', () => {
    const free = { ...ok, gold: 0, inShop: false, free: true };
    expect(buyBlock('kiem_han_thach', free)).toBeNull();
    expect(buyBlock('kiem_han_thach', { ...free, items: empty().map((_, i) => 'x' + i) })).toBe('slots');
  });
  it('refuses when all ITEM_SLOTS slots are full', () => {
    expect(buyBlock('kiem_han_thach', { ...ok, items: empty().map((_, i) => 'x' + i) })).toBe('slots');
    expect(buyBlock('kiem_han_thach', { ...ok, items: empty().map((_, i) => (i === 0 ? '' : 'x' + i)) })).toBeNull();
  });
  it('refuses a duplicate of an item with a passive only', () => {
    const withPassive = Object.values(ITEMS).find((i) => i.passive)!;
    const plain = Object.values(ITEMS).find((i) => !i.passive)!;
    expect(buyBlock(withPassive.id, { ...ok, items: [withPassive.id, ...empty().slice(1)] })).toBe('duplicate');
    expect(buyBlock(plain.id, { ...ok, items: [plain.id, ...empty().slice(1)] })).toBeNull();
  });
});

describe('shop helpers', () => {
  it('usedSlots counts non-empty slots', () => {
    expect(usedSlots(['a', '', 'c'])).toBe(2);
    expect(usedSlots([])).toBe(0);
  });
  it('sell value is half the cost, rounded down', () => {
    expect(sellValue('kiem_han_thach')).toBe(Math.floor(ITEMS.kiem_han_thach!.cost / 2));
    expect(sellValue('nope')).toBe(0);
  });
  it('class hint comes from ITEM_CLASSES', () => {
    expect(suitsClass('truong_pha_le', 'mage')).toBe(true);
    expect(suitsClass('truong_pha_le', 'tank')).toBe(false);
    expect(suitsClass('truong_pha_le', undefined)).toBe(false);
  });
  it('parses icon hints and falls back to the first letter', () => {
    expect(parseIcon({ icon: 'B:#4fc3f7', name: 'x' })).toEqual({ letter: 'B', color: 0x4fc3f7 });
    expect(parseIcon({ name: 'Kiếm' }).letter).toBe('K');
  });
  it('every item has an icon hint and readable stat lines', () => {
    for (const i of Object.values(ITEMS)) {
      expect(parseIcon(i).color).not.toBe(0x9ca3af);
      expect(itemStatLines(i).length).toBeGreaterThan(0);
    }
    expect(itemStatLines({ stats: { attackSpeed: 0.35, ad: 35 } })).toEqual(['+35 Sát thương', '+35% Tốc đánh']);
  });
  it('fail reasons have Vietnamese text', () => {
    expect(shopFailText('gold')).toMatch(/vàng/);
    expect(shopFailText(undefined)).toBeTruthy();
  });
  it('shop zone is around the own nexus / fountain', () => {
    const b = RIFT_MAP.bases.blue;
    expect(inShopZone(b.nexus.x, b.nexus.y, RIFT_MAP, 'blue')).toBe(true);
    expect(inShopZone(b.fountain.x, b.fountain.y, RIFT_MAP, 'blue')).toBe(true);
    const r = RIFT_MAP.bases.red.nexus;
    expect(inShopZone(r.x, r.y, RIFT_MAP, 'blue')).toBe(false);
  });
});
