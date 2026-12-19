import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SERVER_PORT } from '@rift/shared';
import { createGameServer } from './app';
import { parseAllowedOrigins } from './cors';

/*
 * Environment:
 *  PORT             listen port (hosts such as Render set it); default 2567
 *  HOST             bind address; default 0.0.0.0 in production, OS default (all, IPv4+IPv6) in dev
 *  NODE_ENV         "production" disables dev commands (MatchRoom)
 *  ALLOWED_ORIGINS  comma separated page origins allowed to matchmake (see cors.ts); unset = all
 *  CLIENT_DIST      built client to serve at "/" (default ../../client/dist when it exists)
 */
const here = path.dirname(fileURLToPath(import.meta.url));
// Works from both server/src (dev, tsx) and server/dist (production bundle).
const staticDir = process.env.CLIENT_DIST ?? path.resolve(here, '../../client/dist');
const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);
const host = process.env.HOST ?? (process.env.NODE_ENV === 'production' ? '0.0.0.0' : undefined);
const allowedOrigins = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);

const server = createGameServer({ staticDir, allowedOrigins });
await server.listen(port, host);
console.log(
  `[rift] server listening on ${host ?? '*'}:${port} (${process.env.NODE_ENV ?? 'development'}; origins: ${allowedOrigins ? allowedOrigins.join(', ') : 'all'})`,
);

// SIGTERM/SIGINT (host restarts, Ctrl+C) are handled by Colyseus: rooms are disposed gracefully.
