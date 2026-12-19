import { describe, expect, it } from 'vitest';
import { recallCompleted, recallProgress } from './recallLogic';
import { LockWatch } from './lockWatch';

describe('recall', () => {
  it('progress runs 0..1 and is -1 when idle', () => {
    expect(recallProgress(0, 0, 100)).toBe(-1);
    expect(recallProgress(undefined, undefined, 100)).toBe(-1);
    expect(recallProgress(1000, 6000, 3500)).toBeCloseTo(0.5);
    expect(recallProgress(1000, 6000, 6000)).toBe(-1);
  });
  it('completes only when the hero jumped far', () => {
    expect(recallCompleted(true, false, 1500)).toBe(true);
    expect(recallCompleted(true, false, 5)).toBe(false);
    expect(recallCompleted(false, false, 1500)).toBe(false);
    expect(recallCompleted(true, true, 1500)).toBe(false);
  });
});

describe('LockWatch', () => {
  it('drops a lock once after the target is missing past the grace period', () => {
    const w = new LockWatch();
    const seen = new Set(['e1']);
    expect(w.shouldDrop('e1', seen, 0)).toBe(false);
    expect(w.shouldDrop('e1', new Set(), 100)).toBe(false);
    expect(w.shouldDrop('e1', new Set(), 600)).toBe(true);
    expect(w.shouldDrop('e1', new Set(), 900)).toBe(false);
  });
  it('does not drop when the target comes back or there is no lock', () => {
    const w = new LockWatch();
    expect(w.shouldDrop('', new Set(), 0)).toBe(false);
    expect(w.shouldDrop('e1', new Set(), 0)).toBe(false);
    expect(w.shouldDrop('e1', new Set(['e1']), 200)).toBe(false);
    expect(w.shouldDrop('e1', new Set(), 300)).toBe(false);
  });
});
