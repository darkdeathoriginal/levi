import type { RouteFile } from '@levi/core';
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
  while ((await statusFor(config.proxyUrl, routes.probeHost)) !== 418) {
    if (Date.now() > deadline) throw new Error('Traefik did not load the new routes');
    await sleep(100);
  }
}

function statusFor(proxy: URL, host: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const request = http.get(proxy, { headers: { host }, agent: false, timeout: 2_000 }, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(undefined));
  });
}
