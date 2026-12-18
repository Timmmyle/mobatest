import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SERVER_PORT } from '@rift/shared';
import { createGameServer } from './app';

const here = path.dirname(fileURLToPath(import.meta.url));
// Works from both server/src (dev, tsx) and server/dist (production bundle).
const staticDir = process.env.CLIENT_DIST ?? path.resolve(here, '../../client/dist');
const port = Number(process.env.PORT ?? DEFAULT_SERVER_PORT);

const server = createGameServer({ staticDir });
await server.listen(port);
console.log(`[rift] server listening on :${port}`);
