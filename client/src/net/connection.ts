import { Client, type Room } from '@colyseus/sdk';
import { DEFAULT_SERVER_PORT, ROOM_MATCH, type JoinOptions } from '@rift/shared';

/** Page location fields serverUrl() depends on (injectable for tests). */
export interface PageLocation {
  protocol: string;
  hostname: string;
  origin: string;
}

/**
 * Resolves the game server URL.
 *  - `envUrl` (VITE_SERVER_URL, e.g. "wss://rift-clash-server.onrender.com") wins when set. ws/wss/http/https
 *    are all accepted (the Colyseus SDK derives both the HTTP matchmake and the WebSocket endpoint).
 *    On an https page an insecure ws:// or http:// URL is upgraded (browsers block mixed content).
 *  - dev: the Colyseus server on :2567 of the same host (works on LAN too).
 *  - production without env: the page origin (the server serves the client itself).
 */
export function resolveServerUrl(envUrl: string | undefined, dev: boolean, loc: PageLocation): string {
  const fromEnv = envUrl?.trim().replace(/\/+$/, '');
  if (fromEnv) {
    if (loc.protocol === 'https:') return fromEnv.replace(/^ws:\/\//i, 'wss://').replace(/^http:\/\//i, 'https://');
    return fromEnv;
  }
  if (dev) return `${loc.protocol}//${loc.hostname}:${DEFAULT_SERVER_PORT}`;
  return loc.origin;
}

/** HTTP(S) base of a server URL: wss:// → https://, ws:// → http:// (for fetch, e.g. /health). */
export function httpBaseOf(url: string): string {
  return url.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://').replace(/\/+$/, '');
}

/** Server URL of this page (see resolveServerUrl). */
export function serverUrl(): string {
  return resolveServerUrl(import.meta.env.VITE_SERVER_URL as string | undefined, import.meta.env.DEV, location);
}

/** Raw connection (T0.1). T1.2 wraps this into a GameNet (see ./types.ts). */
export interface MatchConnection {
  roomId: string;
  sessionId: string;
  room: Room;
}

export async function connectToMatch(options: JoinOptions = {}): Promise<MatchConnection> {
  const client = new Client(serverUrl());
  const room = await client.joinOrCreate(ROOM_MATCH, options);
  return { roomId: room.roomId, sessionId: room.sessionId, room };
}
