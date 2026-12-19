/*
 * Cross-origin policy for the HTTP routes (Colyseus matchmaking + /health).
 * The client may be served from another domain (Vercel) than the game server (Render).
 *
 * ALLOWED_ORIGINS (comma separated) restricts which page origins may call the server, e.g.
 *   ALLOWED_ORIGINS=https://rift-clash.vercel.app,https://*.vercel.app
 * Empty / unset = allow every origin (dev, LAN, same-origin deploy).
 */
import { matchMaker } from '@colyseus/core';

/** Parsed ALLOWED_ORIGINS: null = allow all. Entries may use one leading "*." wildcard for subdomains. */
export type OriginPolicy = readonly string[] | null;

/** Parses the ALLOWED_ORIGINS env value. "*" or empty means allow all. Trailing slashes are ignored. */
export function parseAllowedOrigins(raw: string | undefined): OriginPolicy {
  const list = (raw ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
    .filter((s) => s.length > 0);
  if (list.length === 0 || list.includes('*')) return null;
  return list;
}

/** True when `origin` (the request's Origin header) may use the server under `policy`. */
export function isOriginAllowed(origin: string | undefined | null, policy: OriginPolicy): boolean {
  if (policy === null) return true;
  // No Origin header: same-origin navigation, curl, health checks – not a browser cross-site call.
  if (!origin) return true;
  const o = origin.trim().replace(/\/+$/, '').toLowerCase();
  for (const entry of policy) {
    if (entry === o) return true;
    // "https://*.vercel.app" matches "https://anything.vercel.app" (any depth).
    const star = entry.indexOf('://*.');
    if (star >= 0) {
      const scheme = entry.slice(0, star + 3);
      const suffix = entry.slice(star + 4); // ".vercel.app"
      if (o.startsWith(scheme) && o.endsWith(suffix) && o.length > scheme.length + suffix.length) return true;
    }
  }
  return false;
}

/** Value for Access-Control-Allow-Origin: the caller's origin when allowed, else null (header omitted). */
export function corsOriginFor(origin: string | undefined | null, policy: OriginPolicy): string | null {
  if (!isOriginAllowed(origin, policy)) return null;
  return origin || '*';
}

/**
 * Installs the policy on Colyseus matchmaking (POST /matchmake/*). A refused origin gets no
 * Access-Control-Allow-Origin header (Colyseus' default "*" is overridden by "null"), so the
 * browser blocks the response and the client cannot get a seat reservation – without a seat
 * the WebSocket connection is refused too.
 */
export function applyMatchmakeCors(policy: OriginPolicy): void {
  matchMaker.controller.getCorsHeaders = (headers: Headers) => ({
    'Access-Control-Allow-Origin': corsOriginFor(headers.get('origin'), policy) ?? 'null',
  });
}
