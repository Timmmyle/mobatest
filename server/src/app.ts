import fs from 'node:fs';
import express from 'express';
import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_MATCH } from '@rift/shared';
import { MatchRoom } from './rooms/MatchRoom';

export interface GameServerOptions {
  /** Directory with the built client (client/dist). Served at "/" when it exists. */
  staticDir?: string;
}

/** Builds the Colyseus server (rooms + HTTP routes) without binding a port. */
export function createGameServer(options: GameServerOptions = {}) {
  return defineServer({
    transport: new WebSocketTransport(),
    greet: false,
    rooms: {
      [ROOM_MATCH]: defineRoom(MatchRoom),
    },
    express: (app) => {
      app.get('/health', (_req, res) => {
        res.json({ ok: true });
      });
      if (options.staticDir && fs.existsSync(options.staticDir)) {
        app.use(express.static(options.staticDir));
      }
    },
  });
}
