import fs from 'node:fs';
import express from 'express';
import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_MATCH } from '@rift/shared';
import { applyMatchmakeCors, corsOriginFor, type OriginPolicy } from './cors';
import { MatchRoom } from './rooms/MatchRoom';

export interface GameServerOptions {
  /** Directory with the built client (client/dist). Served at "/" when it exists. */
  staticDir?: string;
  /** Page origins allowed to call the HTTP routes (see cors.ts). null / omitted = allow all. */
  allowedOrigins?: OriginPolicy;
}

/** Builds the Colyseus server (rooms + HTTP routes) without binding a port. */
export function createGameServer(options: GameServerOptions = {}) {
  const policy = options.allowedOrigins ?? null;
  applyMatchmakeCors(policy);
  return defineServer({
    transport: new WebSocketTransport(),
    greet: false,
    rooms: {
      [ROOM_MATCH]: defineRoom(MatchRoom),
    },
    express: (app) => {
      // Health check for the host (Render) and the client's "server waking up" probe (cross-origin).
      app.get('/health', (req, res) => {
        const allow = corsOriginFor(req.headers.origin, policy);
        if (allow) res.setHeader('Access-Control-Allow-Origin', allow);
        res.setHeader('Cache-Control', 'no-store');
        res.json({ ok: true });
      });
      if (options.staticDir && fs.existsSync(options.staticDir)) {
        app.use(express.static(options.staticDir));
      }
    },
  });
}
