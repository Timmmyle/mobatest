import { describe, expect, it } from 'vitest';
import { PROJECTILE_MIN_SPEED, SKILL_MAX_RANK } from '../constants';
import { HEROES, getHero } from './index';

const heroes = Object.values(HEROES);

/** Visit every object node (arrays and plain objects) with the path of keys. */
function walk(node: unknown, visit: (n: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) node.forEach((c) => walk(c, visit));
  else if (node && typeof node === 'object') {
    visit(node as Record<string, unknown>);
    Object.values(node).forEach((c) => walk(c, visit));
  }
}

const maxOf = (v: unknown): number => (Array.isArray(v) ? Math.max(...v) : (v as number));
const arrays = (skill: unknown): number[][] => {
  const out: number[][] = [];
  walk(skill, (n) => Object.entries(n).forEach(([k, v]) => k !== 'slots' && Array.isArray(v) && typeof v[0] === 'number' && out.push(v)));
  return out;
};

describe('hero data', () => {
  it('registers all heroes and getHero works', () => {
    expect(Object.keys(HEROES).sort()).toEqual(['aldric', 'atlas7', 'elara', 'gorrum', 'ion', 'kage', 'kharzul', 'lumen', 'morghul', 'nguyetco', 'pyra', 'ragna', 'rex', 'thietnguu', 'vesk']);
    expect(getHero('pyra')?.id).toBe('pyra');
    expect(getHero('nope')).toBeUndefined();
  });

  it('has unique hero and skill ids, keys match ids', () => {
    const ids = new Set<string>();
    for (const [key, h] of Object.entries(HEROES)) {
      expect(h.id).toBe(key);
      for (const s of h.skills) {
        expect(ids.has(s.id)).toBe(false);
        ids.add(s.id);
      }
    }
    expect(new Set(heroes.map((h) => h.id)).size).toBe(heroes.length);
  });

  it('skill 1 damage scales clearly with items (ratio high enough to feel a purchase)', () => {
    for (const h of heroes) {
      walk(h.skills[0], (n) => {
        if (n.type !== 'damage') return;
        const amount = n.amount as { adRatio?: number; apRatio?: number };
        if (h.heroClass === 'mage') expect(amount.apRatio, h.id).toBeGreaterThanOrEqual(1);
        else expect(amount.adRatio, h.id).toBeGreaterThanOrEqual(0.75);
      });
    }
  });

  for (const h of heroes) {
    describe(h.id, () => {
      it('has a description-ready passive and skills with Vietnamese descriptions', () => {
        expect(h.passive.description.length).toBeGreaterThan(5);
        h.skills.forEach((s) => expect(s.description.length).toBeGreaterThan(5));
      });

      it('has slots 1/2/3 with maxRank 4/4/2', () => {
        expect(h.skills.map((s) => s.slot)).toEqual([1, 2, 3]);
        expect(h.skills.map((s) => s.maxRank)).toEqual([4, 4, 2]);
        h.skills.forEach((s) => expect(s.maxRank).toBe(SKILL_MAX_RANK[s.slot]));
      });

      it('per-rank arrays have length maxRank', () => {
        for (const s of h.skills) for (const a of arrays(s)) expect(a.length).toBe(s.maxRank);
      });

      it('cooldowns are within the frame', () => {
        const frame = { 1: [5000, 8000], 2: [10000, 16000], 3: [48000, 100000] } as const;
        for (const s of h.skills) {
          const cds = Array.isArray(s.cooldownMs) ? s.cooldownMs : [s.cooldownMs];
          const [lo, hi] = frame[s.slot];
          cds.forEach((c) => {
            expect(c).toBeGreaterThanOrEqual(lo);
            expect(c).toBeLessThanOrEqual(hi);
          });
          // cooldown never increases with rank
          for (let i = 1; i < cds.length; i++) expect(cds[i]).toBeLessThanOrEqual(cds[i - 1]);
        }
      });

      it('hard CC >= 1.25s only on the ult', () => {
        for (const s of h.skills) {
          walk(s, (n) => {
            if (n.type === 'status' && ['stun', 'root', 'airborne'].includes(n.status as string)) {
              if (maxOf(n.durationMs) >= 1250) expect(s.slot).toBe(3);
            }
          });
        }
      });

      it('skillshots are fast enough', () => {
        for (const s of h.skills)
          walk(s, (n) => {
            if (n.kind === 'projectile') expect(n.speed as number).toBeGreaterThanOrEqual(PROJECTILE_MIN_SPEED);
          });
      });

      it('does not use custom blocks', () => {
        for (const s of h.skills)
          walk(s, (n) => {
            expect(n.kind).not.toBe('custom');
            expect(n.type).not.toBe('custom');
          });
      });
    });
  }
});
