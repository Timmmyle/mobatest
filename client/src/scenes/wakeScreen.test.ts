import { describe, expect, it } from 'vitest';
import { WAKE_EXPECTED_MS, WAKE_TIP_MS, WAKE_TIPS, wakeElapsedLabel, wakeProgress, wakeTip } from './wakeScreen';

describe('wakeProgress', () => {
  it('starts at 0 and grows monotonically', () => {
    expect(wakeProgress(0)).toBe(0);
    let prev = 0;
    for (let ms = 1000; ms <= 300_000; ms += 1000) {
      const p = wakeProgress(ms);
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
  });
  it('reaches 90% at the expected time and never 100%', () => {
    expect(wakeProgress(WAKE_EXPECTED_MS)).toBeCloseTo(0.9, 5);
    expect(wakeProgress(10 * WAKE_EXPECTED_MS)).toBeLessThan(1);
    expect(wakeProgress(10 * WAKE_EXPECTED_MS)).toBeGreaterThan(0.95);
  });
});

describe('wakeTip / wakeElapsedLabel', () => {
  it('rotates tips over time and wraps', () => {
    expect(wakeTip(0)).toBe(WAKE_TIPS[0]);
    expect(wakeTip(WAKE_TIP_MS)).toBe(WAKE_TIPS[1]);
    expect(wakeTip(WAKE_TIP_MS * WAKE_TIPS.length)).toBe(WAKE_TIPS[0]);
  });
  it('shows whole seconds', () => {
    expect(wakeElapsedLabel(12_900)).toBe('Đã chờ 12 giây');
    expect(wakeElapsedLabel(-5)).toBe('Đã chờ 0 giây');
  });
});
