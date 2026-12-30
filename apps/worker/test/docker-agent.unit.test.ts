import Docker from 'dockerode';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import util from 'node:util';
import { expect, it, vi } from 'vitest';
import { DockerAgent } from '../src/containers.ts';

it('does not describe every open connection before each request to Docker', async () => {
  const waiting: http.ServerResponse[] = [];
  const server = http.createServer((request, response) => (request.url!.includes('/logs') ? (response.flushHeaders(), waiting.push(response)) : response.end('[]')));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const agent = new DockerAgent({ keepAlive: true });
  const docker = new Docker({ host: '127.0.0.1', port, protocol: 'http', agent } as Docker.DockerOptions);
  const inspect = vi.spyOn(util, 'inspect');
  try {
    await Promise.all(Array.from({ length: 5 }, (_, i) => docker.getContainer(`app${i}`).logs({ follow: true, stdout: true })));
    expect(Object.values(agent.sockets).flat()).toHaveLength(5);
    inspect.mockClear();
    await docker.listContainers();
    const written = inspect.mock.results.map((r) => String(r.value));
    expect(written).toHaveLength(1);
    expect(written[0]).toContain('DockerAgent');
    expect(written[0]!.length).toBeLessThan(2_000);
  } finally {
    inspect.mockRestore();
    waiting.forEach((r) => r.destroy());
    agent.destroy();
    server.close();
  }
});
