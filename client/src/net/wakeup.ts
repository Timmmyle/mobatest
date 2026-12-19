/*
 * "Server waking up" probe. Free hosts (Render free plan) put the server to sleep after ~15 minutes
 * without traffic; the first request then takes ~30–60 s while it boots. Before joining a match the
 * client polls GET /health so the player sees a message instead of a silent hang or an error.
 */

export interface WakeOptions {
  /** HTTP(S) base of the server (see httpBaseOf). */
  baseUrl: string;
  /** Called once when the server is slow or down on the first try (show "server is starting"). */
  onWaiting?: (info: { attempt: number; elapsedMs: number }) => void;
  /** Give up after this long (ms). */
  totalMs?: number;
  /** First probe slower than this → onWaiting (ms). */
  slowAfterMs?: number;
  /** One probe is aborted after this long (ms). Render holds requests while booting. */
  probeTimeoutMs?: number;
  /** Injectable for tests. */
  fetchFn?: (url: string, init: { signal: AbortSignal; cache: 'no-store' }) => Promise<{ ok: boolean }>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export const WAKE_TOTAL_MS = 90_000;
export const WAKE_SLOW_AFTER_MS = 3_000;
export const WAKE_PROBE_TIMEOUT_MS = 20_000;
/** Retry delays grow 1 s, 2 s, 4 s, 8 s, then stay at this cap. */
export const WAKE_MAX_DELAY_MS = 8_000;

/** Delay before retry number `attempt` (1-based). */
export function wakeRetryDelay(attempt: number): number {
  return Math.min(WAKE_MAX_DELAY_MS, 1000 * 2 ** Math.max(0, attempt - 1));
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Polls `${baseUrl}/health` until it answers 2xx or `totalMs` passes.
 * Resolves true when the server is up, false on timeout (the caller still tries to join and reports the error).
 */
export async function waitForServer(opts: WakeOptions): Promise<boolean> {
  const totalMs = opts.totalMs ?? WAKE_TOTAL_MS;
  const slowAfter = opts.slowAfterMs ?? WAKE_SLOW_AFTER_MS;
  const probeTimeout = opts.probeTimeoutMs ?? WAKE_PROBE_TIMEOUT_MS;
  const fetchFn = opts.fetchFn ?? ((url, init) => fetch(url, init));
  const sleep = opts.sleep ?? realSleep;
  const now = opts.now ?? (() => Date.now());
  const url = `${opts.baseUrl.replace(/\/+$/, '')}/health`;
  const start = now();
  let warned = false;
  const warn = (attempt: number) => {
    if (warned) return;
    warned = true;
    opts.onWaiting?.({ attempt, elapsedMs: now() - start });
  };

  for (let attempt = 1; ; attempt++) {
    const ctrl = new AbortController();
    const probe = fetchFn(url, { signal: ctrl.signal, cache: 'no-store' }).then(
      (r) => r.ok,
      () => false,
    );
    const remaining = Math.max(0, totalMs - (now() - start));
    const timeout = sleep(Math.min(probeTimeout, remaining)).then(() => 'timeout' as const);
    let result: boolean | 'timeout';
    if (!warned) {
      // First probe: show the message early if the answer is slow (sleeping server).
      const first = await Promise.race([probe, timeout, sleep(slowAfter).then(() => 'slow' as const)]);
      if (first === 'slow') {
        warn(attempt);
        result = await Promise.race([probe, timeout]);
      } else {
        result = first;
      }
    } else {
      result = await Promise.race([probe, timeout]);
    }
    if (result === true) return true;
    if (result === 'timeout') ctrl.abort();
    warn(attempt);
    const elapsed = now() - start;
    if (elapsed >= totalMs) return false;
    await sleep(Math.min(wakeRetryDelay(attempt), totalMs - elapsed));
    if (now() - start >= totalMs) return false;
  }
}

let prewarmed = false;
/**
 * Fire-and-forget GET /health once per page load (menu open): a sleeping free-tier server starts
 * booting while the player types a name and picks a hero. Errors are ignored.
 */
export function prewarmServer(baseUrl: string): void {
  if (prewarmed || typeof fetch === 'undefined') return;
  prewarmed = true;
  fetch(`${baseUrl.replace(/\/+$/, '')}/health`, { cache: 'no-store' }).catch(() => undefined);
}
