import { type DatabaseQuery, databaseToken, volumeName } from '@levi/core';
import { type Db, findProjectById } from '@levi/db';
import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { Config } from './config.ts';
import type { Containers } from './containers.ts';
import type { Control } from './control.ts';

export const DATABASE_PORT = 3001;
const MAX_REQUEST = 100_000;
/** Each reader takes some memory. */
const MAX_READERS = 3;

async function body(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    if ((size += chunk.length) > MAX_REQUEST) throw new Error('The request is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Lets the dashboard look into the SQLite files of apps, and start a paused app. The rows go straight to it and are
 * not kept anywhere.
 * Only services on the "control" network can reach this, and only the dashboard knows the token.
 */
export function serveDashboard(config: Config, db: Db, containers: Containers, control: Control): Server {
  const expected = Buffer.from(`Bearer ${databaseToken(config.masterKey)}`);
  let readers = 0;

  async function answer(request: IncomingMessage): Promise<{ status: number; content: unknown }> {
    const given = Buffer.from(request.headers.authorization ?? '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { status: 401, content: { error: 'Not allowed' } };
    if (request.method === 'POST' && request.url === '/wake') {
      const { deploymentId, forGood } = JSON.parse(await body(request)) as { deploymentId: string; forGood: boolean };
      return (forGood ? control.wakeForGood(deploymentId) : control.wake(deploymentId)).then(() => ({ status: 200, content: {} }), () => ({ status: 503, content: { error: 'It did not start' } }));
    }
    if (request.method !== 'POST' || request.url !== '/database') return { status: 404, content: { error: 'Not found' } };
    const query = JSON.parse(await body(request)) as DatabaseQuery;
    const project = await findProjectById(db, query.projectId);
    if (!project) return { status: 404, content: { error: 'No such project' } };
    if (readers >= MAX_READERS) return { status: 429, content: { error: 'Busy' } };
    readers++;
    try {
      const folders = project.storage.map((folder) => ({ folder, volume: volumeName(project.id, folder) }));
      return { status: 200, content: await containers.readDatabase(folders, query) };
    } finally {
      readers--;
    }
  }

  const server = createServer((request, response) => {
    answer(request)
      .catch((error: unknown) => {
        console.error('Reading a database failed:', error);
        return { status: 500, content: { error: 'Failed' } };
      })
      .then(({ status, content }) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(content)));
  });
  return server.listen(DATABASE_PORT);
}
