/**
 * Voice limiter: caps concurrent sounds and merges identical sounds fired within a short window.
 * Pure logic (time is passed in) so it can be unit-tested without WebAudio.
 */
export class VoiceLimiter {
  private readonly active: { endsAt: number; priority: number }[] = [];
  private readonly lastPlayed = new Map<string, number>();

  constructor(
    private readonly maxVoices = 8,
    private readonly mergeMs = 50,
    /** Sounds with priority >= this may exceed maxVoices by `overflow` (kills, level up, UI...). */
    private readonly highPriority = 2,
    private readonly overflow = 2,
  ) {}

  /** Returns true when the sound should play; registers it as a voice lasting `durationMs`. */
  tryAcquire(key: string, nowMs: number, durationMs: number, priority = 0): boolean {
    for (let i = this.active.length - 1; i >= 0; i--) if (this.active[i]!.endsAt <= nowMs) this.active.splice(i, 1);
    const last = this.lastPlayed.get(key);
    if (last !== undefined && nowMs - last < this.mergeMs) return false;
    const cap = priority >= this.highPriority ? this.maxVoices + this.overflow : this.maxVoices;
    if (this.active.length >= cap) return false;
    this.active.push({ endsAt: nowMs + durationMs, priority });
    this.lastPlayed.set(key, nowMs);
    return true;
  }

  get voices(): number {
    return this.active.length;
  }
}

/** Volume factor for a world-space sound heard from `distance` px: full inside `full`, silent at `max`. */
export function spatialGain(distance: number, full = 350, max = 1200): number {
  if (distance <= full) return 1;
  if (distance >= max) return 0;
  const k = (max - distance) / (max - full);
  return k * k;
}

/** MIDI note number from a name like "A4", "C#5", "Bb3". */
export function noteToMidi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1] as 'C'];
  return (Number(m[3]) + 1) * 12 + base + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

export function midiToFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}
