import { describe, expect, it } from 'vitest';
import { VoiceLimiter, midiToFreq, noteToMidi, spatialGain } from './limiter';

describe('VoiceLimiter', () => {
  it('merges the same sound within the window', () => {
    const l = new VoiceLimiter(8, 50);
    expect(l.tryAcquire('hit', 1000, 100)).toBe(true);
    expect(l.tryAcquire('hit', 1030, 100)).toBe(false);
    expect(l.tryAcquire('hit', 1050, 100)).toBe(true);
    expect(l.tryAcquire('gold', 1050, 100)).toBe(true);
  });

  it('caps concurrent voices and frees them when they end', () => {
    const l = new VoiceLimiter(3, 0);
    expect(l.tryAcquire('a', 0, 100)).toBe(true);
    expect(l.tryAcquire('b', 0, 100)).toBe(true);
    expect(l.tryAcquire('c', 0, 100)).toBe(true);
    expect(l.tryAcquire('d', 0, 100)).toBe(false);
    expect(l.voices).toBe(3);
    expect(l.tryAcquire('d', 101, 100)).toBe(true);
  });

  it('lets high priority sounds exceed the cap a little', () => {
    const l = new VoiceLimiter(1, 0, 2, 1);
    expect(l.tryAcquire('a', 0, 100)).toBe(true);
    expect(l.tryAcquire('b', 0, 100)).toBe(false);
    expect(l.tryAcquire('kill', 0, 100, 2)).toBe(true);
    expect(l.tryAcquire('levelUp', 0, 100, 2)).toBe(false);
  });
});

describe('spatialGain', () => {
  it('is full near, silent far, monotonic in between', () => {
    expect(spatialGain(0)).toBe(1);
    expect(spatialGain(350)).toBe(1);
    expect(spatialGain(1200)).toBe(0);
    expect(spatialGain(5000)).toBe(0);
    expect(spatialGain(600)).toBeGreaterThan(spatialGain(900));
    expect(spatialGain(900)).toBeGreaterThan(0);
  });
});

describe('notes', () => {
  it('converts names to midi and frequency', () => {
    expect(noteToMidi('A4')).toBe(69);
    expect(noteToMidi('C4')).toBe(60);
    expect(noteToMidi('C#5')).toBe(73);
    expect(noteToMidi('Bb3')).toBe(58);
    expect(midiToFreq(69)).toBeCloseTo(440);
    expect(() => noteToMidi('H2')).toThrow();
  });
});
