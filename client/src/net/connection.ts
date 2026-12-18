import { Client, type Room } from '@colyseus/sdk';
import { DEFAULT_SERVER_PORT, ROOM_MATCH, type JoinOptions } from '@rift/shared';

/**
 * Server URL: VITE_SERVER_URL if set; in dev the Colyseus server on :2567 of the same host;
 * in production the page origin (the server serves the client).
 */
export function serverUrl(): string {
  const fromEnv = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (fromEnv) return fromEnv;
  if (import.meta.env.DEV) return `${location.protocol}//${location.hostname}:${DEFAULT_SERVER_PORT}`;
  return location.origin;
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
