import { HEALTH_HEADER, healthHost, type RouteFile } from '@levi/core';
import { readFile, rename, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Config } from './config.ts';

const CONFIRM_MS = 15_000;

/** Traefik reads its routes from a file. A rename replaces it in one step, so it never sees half a file. */
export async function publishRoutes(config: Config, routes: RouteFile): Promise<void> {
  const file = path.join(config.routesDir, 'apps.yml');
  const current = await readFile(file, 'utf8').catch(() => undefined);
  if (current !== routes.content) {
    const temporary = path.join(config.routesDir, 'apps.tmp');
    await writeFile(temporary, routes.content);
    await rename(temporary, file);
  }
  const deadline = Date.now() + CONFIRM_MS;
  while ((await ask(config.proxyUrl, routes.probeHost))?.status !== 418) {
    if (Date.now() > deadline) throw new Error('Traefik did not load the new routes');
    await sleep(100);
  }
}

/** Traefik's counters, in Prometheus' text format. */
export async function proxyMetrics(config: Config): Promise<string> {
  const answer = await ask(config.proxyUrl, config.metricsHost);
  if (answer?.status !== 200) throw new Error(`Traefik's counters are not available (${answer?.status ?? 'no answer'})`);
  return answer.body;
}

/**
 * Asks an app the same question as when it started. Traefik answers for an app that cannot be reached, with 502 or 504.
 * "no route": Traefik does not know this version yet, or not any more.
 */
export function askApp(config: Config, deploymentId: string, path: string): Promise<{ problem?: string } | 'no route' | 'no proxy'> {
  return new Promise((resolve) => {
    const silent = { problem: 'it does not answer' };
    const { hostname, port } = config.proxyUrl;
    const request = http.get({ hostname, port, path, headers: { host: healthHost(deploymentId) }, agent: false, timeout: 10_000 }, (response) => {
      const status = response.statusCode!;
      response.on('error', () => undefined);
      response.resume();
      if (status === 502 || status === 504) resolve(silent);
      else if (status >= 500) resolve({ problem: `it answers with status ${status}` });
      else resolve(response.headers[HEALTH_HEADER.toLowerCase()] ? {} : 'no route');
    });
    request.on('timeout', () => {
      resolve(silent);
      request.destroy();
    });
    request.on('error', (error: NodeJS.ErrnoException) => resolve(['ECONNRESET', 'EPIPE'].includes(error.code ?? '') ? silent : 'no proxy'));
  });
}

function ask(proxy: URL, host: string): Promise<{ status: number | undefined; body: string } | undefined> {
  return new Promise((resolve) => {
    const request = http.get(proxy, { headers: { host }, agent: false, timeout: 2_000 }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('error', () => resolve(undefined));
      response.on('end', () => resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(undefined));
  });
}
