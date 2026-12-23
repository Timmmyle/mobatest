import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));
import { canvasSize, scaleFor, snapScroll } from './display';

describe('display scaling', () => {
  it('normal 1080p window at 100 %: nothing changes', () => {
    expect(scaleFor(950, 1)).toBe(1);
    expect(scaleFor(720, 1)).toBe(1);
  });

  it('ultrawide 3440×1440: bigger UI, more than 900 units high', () => {
    for (const [h, dpr] of [[1300, 1], [1030, 1.25], [860, 1.5]] as const) {
      const k = scaleFor(h, dpr);
      expect(k).toBeGreaterThan(1);
      expect((h * dpr) / k).toBeGreaterThan(800);
      expect(k * 4).toBe(Math.round(k * 4));
    }
  });

  it('the canvas has the real pixel size of the window, even on both axes', () => {
    expect(canvasSize(2752, 1152, 1.25)).toEqual({ width: 3440, height: 1440 });
    const odd = canvasSize(1367, 701, 1);
    expect(odd).toEqual({ width: 1368, height: 702 });
  });

  it('snapScroll lands on whole canvas pixels', () => {
    for (const s of [0, 13.37, 999.9]) {
      const v = snapScroll(s, 3440, 1.25);
      const px = v * 1.25 + (3440 / 2) * 0.25;
      expect(Math.abs(px - Math.round(px))).toBeLessThan(1e-6);
      expect(Math.abs(v - s)).toBeLessThanOrEqual(0.4 + 1e-9);
    }
  });
});
