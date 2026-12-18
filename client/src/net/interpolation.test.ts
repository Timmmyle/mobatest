import { describe, expect, it } from 'vitest';
import { InterpolationBuffer, InterpolationSet, ServerClock, TELEPORT_DISTANCE, lerpAngle } from './interpolation';
import { DelayLine, lagFromQuery } from './lag';

describe('InterpolationBuffer', () => {
  it('lerps between the two samples around t', () => {
    const b = new InterpolationBuffer();
    b.push({ t: 0, x: 0, y: 0, facing: 0 });
    b.push({ t: 50, x: 10, y: 20, facing: 0 });
    expect(b.sample(25)).toMatchObject({ x: 5, y: 10 });
  });

  it('holds the first / last sample outside the range', () => {
    const b = new InterpolationBuffer();
    b.push({ t: 100, x: 1, y: 1, facing: 0 });
    b.push({ t: 150, x: 2, y: 2, facing: 0 });
    expect(b.sample(50)).toMatchObject({ x: 1, y: 1 });
    expect(b.sample(400)).toMatchObject({ x: 2, y: 2 });
    expect(new InterpolationBuffer().sample(0)).toBeUndefined();
  });

  it('walks forward through many samples and drops old ones', () => {
    const b = new InterpolationBuffer();
    for (let i = 0; i <= 20; i++) b.push({ t: i * 50, x: i * 10, y: 0, facing: 0 });
    expect(b.sample(512.5)!.x).toBeCloseTo(102.5, 9);
    expect(b.size).toBeLessThan(21);
    expect(b.sample(975)!.x).toBeCloseTo(195, 9);
  });

  it('ignores out-of-order samples and replaces equal timestamps', () => {
    const b = new InterpolationBuffer();
    b.push({ t: 100, x: 0, y: 0, facing: 0 });
    b.push({ t: 50, x: 999, y: 0, facing: 0 });
    b.push({ t: 100, x: 5, y: 0, facing: 0 });
    expect(b.size).toBe(1);
    expect(b.sample(100)!.x).toBe(5);
  });

  it('snaps instead of sliding across a teleport', () => {
    const b = new InterpolationBuffer();
    b.push({ t: 0, x: 0, y: 0, facing: 0 });
    b.push({ t: 50, x: TELEPORT_DISTANCE + 100, y: 0, facing: 0 });
    expect(b.sample(25)!.x).toBe(0);
    expect(b.sample(50)!.x).toBe(TELEPORT_DISTANCE + 100);
  });

  it('interpolates facing along the shortest arc', () => {
    expect(lerpAngle(3, -3, 0.5)).toBeCloseTo(Math.PI, 1);
    expect(lerpAngle(0, 1, 0.5)).toBeCloseTo(0.5, 9);
  });

  it('InterpolationSet drops entities that disappeared', () => {
    const s = new InterpolationSet();
    s.push('a', { t: 0, x: 1, y: 1, facing: 0 });
    s.push('b', { t: 0, x: 2, y: 2, facing: 0 });
    s.retain(new Set(['a']));
    expect(s.sample('a', 0)).toBeDefined();
    expect(s.sample('b', 0)).toBeUndefined();
  });
});

describe('ServerClock', () => {
  it('tracks the least-delayed packets and ignores late (jittered) ones', () => {
    const c = new ServerClock();
    // server time = local + 5000, packets arrive with 0..40ms random-ish extra delay
    const delays = [0, 30, 10, 40, 0, 20, 35, 5, 0, 25];
    for (let i = 0; i < 200; i++) {
      const serverT = i * 50;
      const local = serverT - 5000 + delays[i % delays.length]!;
      c.observe(serverT, local);
    }
    // estimate stays close to the fastest path (offset 5000), not the average (~4983)
    expect(c.now(0)).toBeGreaterThan(4990);
    expect(c.now(0)).toBeLessThanOrEqual(5000);
  });

  it('re-syncs instantly on a big jump', () => {
    const c = new ServerClock();
    c.observe(1000, 0);
    c.observe(100000, 50);
    expect(c.now(50)).toBe(100000);
  });
});

describe('lag simulation', () => {
  it('parses ?lag & ?jitter', () => {
    expect(lagFromQuery('?lag=100&jitter=20')).toEqual({ lagMs: 100, jitterMs: 20 });
    expect(lagFromQuery('?lag=abc')).toEqual({ lagMs: 0, jitterMs: 0 });
    expect(lagFromQuery(undefined)).toEqual({ lagMs: 0, jitterMs: 0 });
  });

  it('delays in order, runs synchronously without lag', () => {
    const out: number[] = [];
    new DelayLine({ lagMs: 0, jitterMs: 0 }).run(() => out.push(1));
    expect(out).toEqual([1]);

    let now = 0;
    const scheduled: { at: number; fn: () => void }[] = [];
    const rnd = [0.9, 0.0, 0.5];
    let r = 0;
    const line = new DelayLine(
      { lagMs: 100, jitterMs: 50 },
      () => now,
      (fn, ms) => scheduled.push({ at: now + ms, fn }),
      () => rnd[r++ % rnd.length]!,
    );
    line.run(() => out.push(2));
    now = 10;
    line.run(() => out.push(3)); // would be due at 110 < 145 → pushed back to keep order
    const ats = scheduled.map((s) => s.at);
    expect(ats[0]).toBeCloseTo(145, 9);
    expect(ats[1]).toBeGreaterThanOrEqual(ats[0]!);
  });
});
