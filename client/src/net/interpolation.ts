/*
 * Entity interpolation: other units are drawn INTERPOLATION_DELAY_MS in the past, between the
 * two server samples around that time. Plus a server-clock estimator mapping local time → match time.
 */

export interface Sample {
  /** Server match time (ms). */
  t: number;
  x: number;
  y: number;
  facing: number;
}

/** Jumps larger than this between two consecutive samples are drawn as a snap (blink, respawn). */
export const TELEPORT_DISTANCE = 300;

export class InterpolationBuffer {
  private samples: Sample[] = [];

  get size(): number {
    return this.samples.length;
  }

  get latest(): Sample | undefined {
    return this.samples[this.samples.length - 1];
  }

  /** Adds a sample. Out-of-order / duplicate times are ignored (latest wins for equal t). */
  push(s: Sample): void {
    const last = this.samples[this.samples.length - 1];
    if (last && s.t < last.t) return;
    if (last && s.t === last.t) {
      this.samples[this.samples.length - 1] = s;
      return;
    }
    this.samples.push(s);
    if (this.samples.length > 64) this.samples.shift(); // ~3 s at 20 Hz
  }

  /** Interpolated state at server time `t`. Holds the oldest/newest sample outside the range. */
  sample(t: number): Sample | undefined {
    const s = this.samples;
    if (s.length === 0) return undefined;
    // drop samples no longer needed (keep the last one at or before t)
    while (s.length > 2 && s[1]!.t <= t) s.shift();
    const a = s[0]!;
    if (t <= a.t || s.length === 1) return { ...a, t };
    const b = s[1]!;
    if (t >= b.t) return { ...b, t };
    if (Math.hypot(b.x - a.x, b.y - a.y) > TELEPORT_DISTANCE) return { ...a, t };
    const k = (t - a.t) / (b.t - a.t);
    return { t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, facing: lerpAngle(a.facing, b.facing, k) };
  }
}

export function lerpAngle(a: number, b: number, k: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

/**
 * Estimates the current server match time from (serverTime, localReceiveTime) pairs.
 * The offset follows the *least delayed* packets: rises fast, sinks slowly, so jitter
 * (late packets) does not drag the clock back. Big disagreements re-sync instantly.
 */
export class ServerClock {
  private offset = 0;
  private synced = false;

  get isSynced(): boolean {
    return this.synced;
  }

  observe(serverTimeMs: number, localNowMs: number): void {
    const sample = serverTimeMs - localNowMs;
    if (!this.synced || Math.abs(sample - this.offset) > 1000) {
      this.offset = sample;
      this.synced = true;
      return;
    }
    const rate = sample > this.offset ? 0.5 : 0.02;
    this.offset += (sample - this.offset) * rate;
  }

  /** Estimated server time now. */
  now(localNowMs: number): number {
    return localNowMs + this.offset;
  }
}

/** Positions of interpolated entities keyed by id. */
export class InterpolationSet {
  private buffers = new Map<string, InterpolationBuffer>();

  push(id: string, s: Sample): void {
    let b = this.buffers.get(id);
    if (!b) {
      b = new InterpolationBuffer();
      this.buffers.set(id, b);
    }
    b.push(s);
  }

  /** Removes buffers whose id is not in `alive`. */
  retain(alive: ReadonlySet<string>): void {
    for (const id of this.buffers.keys()) if (!alive.has(id)) this.buffers.delete(id);
  }

  delete(id: string): void {
    this.buffers.delete(id);
  }

  sample(id: string, t: number): Sample | undefined {
    return this.buffers.get(id)?.sample(t);
  }
}

