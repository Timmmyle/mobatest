import { describe, expect, it } from 'vitest';
import { miniSize, miniToWorld, worldToMini } from './minimapLogic';

const g = { w: 200, h: 100, worldW: 4000, worldH: 2000 };

describe('minimap geometry', () => {
  it('keeps the aspect ratio', () => {
    expect(miniSize(4320, 2880, 210)).toEqual({ w: 210, h: 140 });
  });
  it('maps world <-> minimap and clamps clicks', () => {
    expect(worldToMini(g, 2000, 1000)).toEqual({ x: 100, y: 50 });
    expect(miniToWorld(g, 100, 50)).toEqual({ x: 2000, y: 1000 });
    expect(miniToWorld(g, -20, 500)).toEqual({ x: 0, y: 2000 });
  });
});
