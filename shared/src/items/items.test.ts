import { describe, expect, it } from 'vitest';
import { MAX_CDR } from '../constants';
import { ITEM_CLASSES, ITEMS } from './index';

const items = Object.values(ITEMS);

describe('items', () => {
  it('has 12 items with matching ids', () => {
    expect(items).toHaveLength(12);
    for (const [k, it_] of Object.entries(ITEMS)) expect(it_.id).toBe(k);
  });
  it('prices are within 300-3000', () => {
    for (const i of items) {
      expect(i.cost).toBeGreaterThanOrEqual(300);
      expect(i.cost).toBeLessThanOrEqual(3000);
    }
  });
  it('has name, description, icon and some effect', () => {
    for (const i of items) {
      expect(i.name && i.description && i.icon).toBeTruthy();
      expect(Object.keys(i.stats).length).toBeGreaterThan(0);
    }
  });
  it('each class has at least 2 suitable items', () => {
    for (const c of ['tank', 'fighter', 'assassin', 'mage', 'marksman'] as const) {
      expect(Object.values(ITEM_CLASSES).filter((cs) => cs.includes(c)).length).toBeGreaterThanOrEqual(2);
    }
    expect(Object.keys(ITEM_CLASSES).sort()).toEqual(Object.keys(ITEMS).sort());
  });
  it('item cdr per item stays below MAX_CDR (sum of 3 may exceed; engine clamps)', () => {
    for (const i of items) expect(i.stats.cdr ?? 0).toBeLessThanOrEqual(MAX_CDR);
  });
});
