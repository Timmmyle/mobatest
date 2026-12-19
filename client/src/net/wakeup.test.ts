import { describe, expect, it } from 'vitest';
import { httpBaseOf, resolveServerUrl } from './connection';
import { waitForServer, wakeRetryDelay, type WakeOptions } from './wakeup';

/** Virtual clock: sleep advances time and resolves on the next macrotask (so settled probes win races). */
function fakeTime() {
  let t = 0;
  return {
    now: () => t,
    sleep: (ms: number) =>
      new Promise<void>((r) => {
        t += ms;
        setTimeout(r, 0);
      }),
  };
}

type Fetch = NonNullable<WakeOptions['fetchFn']>;

describe('resolveServerUrl', () => {
  const http = { protocol: 'http:', hostname: '192.168.1.5', origin: 'http://192.168.1.5:5173' };
  const https = { protocol: 'https:', hostname: 'rift.vercel.app', origin: 'https://rift.vercel.app' };

  it('dev without env → :2567 on the page host', () => {
    expect(resolveServerUrl(undefined, true, http)).toBe('http://192.168.1.5:2567');
  });
  it('production without env → page origin', () => {
    expect(resolveServerUrl('', false, https)).toBe('https://rift.vercel.app');
  });
  it('env wins, trailing slash removed', () => {
    expect(resolveServerUrl('wss://x.onrender.com/', false, https)).toBe('wss://x.onrender.com');
  });
  it('https page upgrades insecure env URLs', () => {
    expect(resolveServerUrl('ws://x.onrender.com', false, https)).toBe('wss://x.onrender.com');
    expect(resolveServerUrl('http://x.onrender.com', false, https)).toBe('https://x.onrender.com');
    expect(resolveServerUrl('ws://localhost:2567', true, http)).toBe('ws://localhost:2567');
  });
  it('httpBaseOf maps ws schemes to http', () => {
    expect(httpBaseOf('wss://x.onrender.com/')).toBe('https://x.onrender.com');
    expect(httpBaseOf('ws://localhost:2567')).toBe('http://localhost:2567');
    expect(httpBaseOf('https://a.b')).toBe('https://a.b');
  });
});

describe('waitForServer', () => {
  it('server up: one probe, no waiting message', async () => {
    const clock = fakeTime();
    const urls: string[] = [];
    const fetchFn: Fetch = async (url) => {
      urls.push(url);
      return { ok: true };
    };
    let waited = 0;
    const ok = await waitForServer({ baseUrl: 'https://s.example/', fetchFn, ...clock, onWaiting: () => waited++ });
    expect(ok).toBe(true);
    expect(urls).toEqual(['https://s.example/health']);
    expect(waited).toBe(0);
  });

  it('down twice then up: retries with backoff, warns once', async () => {
    const clock = fakeTime();
    let calls = 0;
    const fetchFn: Fetch = async () => {
      calls++;
      if (calls <= 2) throw new TypeError('Failed to fetch');
      return { ok: true };
    };
    let waited = 0;
    const ok = await waitForServer({ baseUrl: 'http://s', fetchFn, ...clock, onWaiting: () => waited++ });
    expect(ok).toBe(true);
    expect(calls).toBe(3);
    expect(waited).toBe(1);
  });

  it('non-2xx (e.g. 502 while booting) counts as not ready', async () => {
    const clock = fakeTime();
    let calls = 0;
    const fetchFn: Fetch = async () => ({ ok: ++calls > 1 });
    expect(await waitForServer({ baseUrl: 'http://s', fetchFn, ...clock })).toBe(true);
    expect(calls).toBe(2);
  });

  it('never answers: gives up after totalMs and aborts hung probes', async () => {
    const clock = fakeTime();
    let aborted = 0;
    const fetchFn: Fetch = (_url, init) =>
      new Promise((_r, reject) => {
        init.signal.addEventListener('abort', () => {
          aborted++;
          reject(new Error('aborted'));
        });
      });
    let waited = 0;
    const ok = await waitForServer({ baseUrl: 'http://s', fetchFn, ...clock, totalMs: 90_000, onWaiting: () => waited++ });
    expect(ok).toBe(false);
    expect(waited).toBe(1);
    expect(aborted).toBeGreaterThan(0);
    expect(clock.now()).toBeGreaterThanOrEqual(90_000);
  });

  it('backoff doubles and is capped', () => {
    expect([1, 2, 3, 4, 5, 9].map(wakeRetryDelay)).toEqual([1000, 2000, 4000, 8000, 8000, 8000]);
  });
});
