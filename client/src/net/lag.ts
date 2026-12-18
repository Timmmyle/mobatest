/*
 * Network condition simulator for testing prediction / interpolation by hand.
 * URL query: ?lag=100 → +100 ms one-way in EACH direction (RTT +200 ms); ?jitter=30 → up to +30 ms
 * random extra per message (order is preserved, like TCP/WebSocket).
 */

export interface LagSettings {
  /** One-way delay added to each direction, ms. */
  lagMs: number;
  /** Random extra one-way delay 0..jitterMs, ms. */
  jitterMs: number;
}

export function lagFromQuery(search: string | undefined): LagSettings {
  const q = new URLSearchParams(search ?? '');
  const num = (k: string) => {
    const v = Number(q.get(k));
    return Number.isFinite(v) && v > 0 ? Math.min(v, 2000) : 0;
  };
  return { lagMs: num('lag'), jitterMs: num('jitter') };
}

type Scheduler = (fn: () => void, ms: number) => unknown;

/** Delays callbacks while keeping their order. With no lag it runs them synchronously. */
export class DelayLine {
  private lastDue = 0;

  constructor(
    private settings: LagSettings,
    private now: () => number = () => performance.now(),
    private schedule: Scheduler = (fn, ms) => setTimeout(fn, ms),
    private random: () => number = Math.random,
  ) {}

  get enabled(): boolean {
    return this.settings.lagMs > 0 || this.settings.jitterMs > 0;
  }

  run(fn: () => void): void {
    if (!this.enabled) {
      fn();
      return;
    }
    const t = this.now();
    const due = Math.max(this.lastDue, t + this.settings.lagMs + this.random() * this.settings.jitterMs);
    this.lastDue = due;
    this.schedule(fn, due - t);
  }
}
