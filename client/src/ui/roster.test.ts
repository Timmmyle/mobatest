import { describe, expect, it } from 'vitest';
import { HEROES } from '@rift/shared';
import { CLASS_ORDER, heroStatLines, ROSTER, isPlayable, resolveSelection, rosterByClass } from './roster';

describe('roster', () => {
  it('has 15 unique heroes, 3 per class', () => {
    expect(ROSTER).toHaveLength(15);
    expect(new Set(ROSTER.map((r) => r.id)).size).toBe(15);
    for (const g of rosterByClass()) expect(g.heroes).toHaveLength(3);
    expect(rosterByClass().map((g) => g.heroClass)).toEqual([...CLASS_ORDER]);
  });

  it('every implemented hero appears in the roster with matching class and world', () => {
    for (const def of Object.values(HEROES)) {
      const r = ROSTER.find((x) => x.id === def.id);
      expect(r, def.id).toBeDefined();
      expect(r!.heroClass).toBe(def.heroClass);
      expect(r!.world).toBe(def.world);
    }
  });

  it('locks ids without a HeroDef', () => {
    expect(isPlayable('aldric', HEROES)).toBe(true);
    expect(isPlayable('unknown_hero', HEROES)).toBe(false);
    expect(isPlayable('toString', HEROES)).toBe(false);
  });

  it('resolveSelection falls back to the first playable hero (roster order: tanks first)', () => {
    expect(resolveSelection('elara', HEROES)).toBe('elara');
    expect(resolveSelection('unknown_hero', HEROES)).toBe('gorrum');
    expect(resolveSelection(null, HEROES)).toBe('gorrum');
    expect(resolveSelection('x', {})).toBe('');
  });

  it('lists level-1 stats with overrides applied', () => {
    const lines = heroStatLines({ heroClass: 'tank', statOverrides: { maxHp: 50 } });
    expect(lines[0]).toBe('Máu 700');
    expect(lines).toHaveLength(7);
    expect(lines).toContain('Tốc chạy 330');
  });
});

describe('heroStatLines with overrides', () => {
  it('adds the hero overrides to the class stats', () => {
    expect(heroStatLines(HEROES['lumen']!)).toContain('Tầm đánh 480');
    expect(heroStatLines(HEROES['rex']!)).toContain('Tầm đánh 550');
  });
});
