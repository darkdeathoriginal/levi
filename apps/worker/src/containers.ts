import { APP_PORT, containerName, type DatabaseQuery, type DatabaseView, type EnvVars, type RuntimeKind } from '@levi/core';
import { dockerSince } from '@levi/telemetry';
import Docker from 'dockerode';
import type { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { Agent } from 'node:http';
import { hostname } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { AppNetworks, isIsolated } from './app-networks.ts';
import type { Config } from './config.ts';

const LABEL = 'levi.managed';
const DEPLOYMENT_LABEL = 'levi.deployment';

/**
 * Keeps connections to Docker open. Before each request docker-modem turns its options into text for a debug message,
 * also when nobody asked for it. Without a short answer here, that text has every open connection in it: with 18 apps
 * that was a million characters each time, and it kept the processor busy all day.
 */
export class DockerAgent extends Agent {
  [inspect.custom](): string {
    return 'DockerAgent';
  }
}

export interface AppContainer {
  id: string;
  deploymentId: string;
  running: boolean;
  /** Whether it has a network of its own. Those from before Levi made one share theirs. */
  isolated: boolean;
  /** Left over from a replacement that was interrupted. */
  leftover: boolean;
}

export interface AppSpec {
  deploymentId: string;
  image: string;
  kind: RuntimeKind;
  env: EnvVars;
  memoryMb: number;
  healthPath: string;
  storage: StoredFolder[];
}

/** A folder of an app that is kept in a volume. */
export interface StoredFolder {
  volume: string;
  path: string;
  labels: Record<string, string>;
}

/** Calls the app on its network address, so a server that only listens on localhost does not pass. */
const PROBE_SCRIPT = `
fetch('http://' + require('os').hostname() + ':${APP_PORT}' + process.argv[1], { redirect: 'manual', signal: AbortSignal.timeout(15000) })
  .then((r) => { console.log('answered with status ' + r.status); process.exit(r.status < 500 ? 0 : 1); })
  .catch((e) => { console.log('did not answer (' + (e.cause?.code ?? e.name) + ')'); process.exit(1); });`;

const DATABASE_READER = fileURLToPath(new URL('read-database.ts', import.meta.url));

export const isNotFound = (error: unknown) => (error as { statusCode?: number }).statusCode === 404;

const mounts = (folders: StoredFolder[]) => folders.map((f) => ({ Type: 'volume' as const, Source: f.volume, Target: f.path }));

/** Docker prefixes each piece of output with 8 bytes: the stream, then the length. */
function demux(data: Buffer): string {
  const parts: Buffer[] = [];
  for (let at = 0; at + 8 <= data.length; ) {
    const length = data.readUInt32BE(at + 4);
    parts.push(data.subarray(at + 8, at + 8 + length));
    at += 8 + length;
  }
  return Buffer.concat(parts).toString('utf8').trim();
}

export class Containers {
  // Reuses connections. The worker asks Docker something every few seconds, and on Docker Desktop each new
  // connection is expensive.
  readonly #docker = new Docker({ agent: new DockerAgent({ keepAlive: true, maxFreeSockets: 4 }) } as Docker.DockerOptions);
  readonly #config: Config;
  readonly networks: AppNetworks;

  constructor(config: Config) {
    this.#config = config;
    this.networks = new AppNetworks(this.#docker, config.appsAddresses);
  }

  async list(): Promise<AppContainer[]> {
    const all = await this.#docker.listContainers({ all: true, filters: { label: [`${LABEL}=1`, DEPLOYMENT_LABEL] } });
    return all.map((c) => {
      const deploymentId = c.Labels[DEPLOYMENT_LABEL]!;
      return {
        id: c.Id,
        deploymentId,
        running: c.State === 'running',
        isolated: isIsolated(deploymentId, Object.keys(c.NetworkSettings.Networks)),
        leftover: !c.Names.includes(`/${containerName(deploymentId)}`),
      };
    });
  }

  /** How often Docker has restarted the containers of these deployments. One that is not there is left out. */
  async restarts(deploymentIds: string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    for (const id of deploymentIds) {
      try {
        result.set(id, (await this.#docker.getContainer(containerName(id)).inspect()).RestartCount);
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    }
    return result;
  }

  /** Makes sure that the folders exist and that the app may write to them. A new one starts as it is in the image. */
  async prepareStorage(spec: AppSpec): Promise<void> {
    if (!spec.storage.length) return;
    for (const { volume, labels } of spec.storage) await this.#docker.createVolume({ Name: volume, Labels: labels });
    const name = `${containerName(spec.deploymentId)}-storage`;
    await this.#discard(name);
    const container = await this.#docker.createContainer({
      name,
      Image: spec.image,
      User: '0',
      Entrypoint: ['chown', 'node:node'],
      Cmd: spec.storage.map((f) => f.path),
      HostConfig: { NetworkMode: 'none', CapDrop: ['ALL'], CapAdd: ['CHOWN'], Mounts: mounts(spec.storage) },
    });
    try {
      await container.start();
      const { StatusCode } = (await container.wait()) as { StatusCode: number };
      if (StatusCode !== 0) throw new Error(`The lasting folders could not be prepared: ${await this.#recentLogs(container)}`);
    } finally {
      await this.#discard(name);
    }
  }

  /** Looks into a SQLite file of an app, in a container that can reach nothing else. */
  async readDatabase(folders: { folder: string; volume: string }[], query: DatabaseQuery): Promise<DatabaseView> {
    const existing: StoredFolder[] = [];
    for (const { folder, volume } of folders) {
      // Docker would make a missing one, but without its labels.
      const found = await this.#docker.getVolume(volume).inspect().catch((error: unknown) => {
        if (!isNotFound(error)) throw error;
      });
      if (found) existing.push({ volume, path: `/data/${folder}`, labels: {} });
    }
    if (!existing.length) return { files: [] };

    const { Image } = await this.#docker.getContainer(hostname()).inspect();
    const name = `levi-database-${randomUUID()}`;
    const container = await this.#docker.createContainer({
      name,
      Image,
      User: 'node',
      Cmd: ['timeout', '--signal=KILL', '20', 'node', DATABASE_READER, JSON.stringify(query)],
      // Otherwise Compose takes it for the worker.
      Labels: { 'com.docker.compose.project': '', 'com.docker.compose.service': '' },
      HostConfig: {
        AutoRemove: true,
        NetworkMode: 'none',
        ReadonlyRootfs: true,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges'],
        Memory: 384 * 1024 * 1024,
        MemorySwap: 384 * 1024 * 1024,
        NanoCpus: 1_000_000_000,
        PidsLimit: 64,
        // What apps store does not belong into Docker's logs.
        LogConfig: { Type: 'none', Config: {} },
        // Not read-only: SQLite needs its helper file to read a database that is in use.
        Mounts: mounts(existing),
      },
    });
    let timer: NodeJS.Timeout | undefined;
    try {
      const stream = (await container.attach({ stream: true, stdout: true, stderr: true })) as unknown as Readable;
      timer = setTimeout(() => stream.destroy(new Error('The database reader did not finish')), 30_000);
      await container.start();
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(chunk as Buffer);
      return JSON.parse(demux(Buffer.concat(chunks))) as DatabaseView;
    } finally {
      clearTimeout(timer);
      // It removes itself, unless something went wrong. 409: it is doing so right now.
      await this.#discard(name).catch((error: { statusCode?: number }) => {
        if (error.statusCode !== 409) throw error;
      });
    }
  }

  async #discard(name: string): Promise<void> {
    await this.#docker.getContainer(name).remove({ force: true }).catch((error: unknown) => {
      if (!isNotFound(error)) throw error;
    });
  }

  /**
   * Starts a container and waits until it answers. If it never does, it is removed again. One that already runs is
   * replaced only then, unless the app keeps data, which two of them could spoil.
   */
  async start(spec: AppSpec, signal: AbortSignal): Promise<void> {
    const finalName = containerName(spec.deploymentId);
    const old = await this.#docker.getContainer(finalName).inspect().catch((error: unknown) => {
      if (!isNotFound(error)) throw error;
    });
    const replaces = old?.State.Running && !spec.storage.length;
    const name = replaces ? `${finalName}-next` : finalName;
    await this.remove(name);
    const network = await this.networks.prepare(spec.deploymentId);
    const memory = (spec.kind === 'static' ? 128 : spec.memoryMb) * 1024 * 1024;
    const container = await this.#docker.createContainer({
      name,
      Image: spec.image,
      // Two memory pools instead of eight for each processor. An app that sets it itself keeps its own value.
      Env: Object.entries({ MALLOC_ARENA_MAX: '2', ...spec.env, PORT: String(APP_PORT), HOSTNAME: '0.0.0.0' }).map(([k, v]) => `${k}=${v}`),
      Labels: { [LABEL]: '1', [DEPLOYMENT_LABEL]: spec.deploymentId },
      HostConfig: {
        NetworkMode: network,
        Memory: memory,
        MemorySwap: memory,
        NanoCpus: 1_000_000_000,
        PidsLimit: 256,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges'],
        Init: true,
        Mounts: mounts(spec.storage),
        LogConfig: { Type: 'json-file', Config: { 'max-size': '10m', 'max-file': '3' } },
      },
    });
    try {
      await container.start();
      await this.#waitUntilHealthy(container, spec, signal);
      // Only now: a crash during start should show as a crash, not as a restart loop.
      await container.update({ RestartPolicy: { Name: 'unless-stopped' } });
      if (replaces) {
        const previous = this.#docker.getContainer(old.Id);
        await previous.rename({ name: `${finalName}-old` });
        await container.rename({ name: finalName });
        await this.#stopAndRemove(previous);
      }
    } catch (error) {
      const output = await this.#recentLogs(container);
      await this.remove(container.id);
      if (output) (error as Error).message += `\n\nLast output of the app:\n${output}`;
      throw error;
    }
  }

  async #waitUntilHealthy(container: Docker.Container, spec: AppSpec, signal: AbortSignal): Promise<void> {
    const deadline = Date.now() + this.#config.healthTimeoutMs;
    const command =
      spec.kind === 'static'
        ? ['sh', '-c', `wget -q -T 5 -O /dev/null "http://$(hostname):${APP_PORT}/__levi/health"`]
        : ['node', '-e', PROBE_SCRIPT, spec.healthPath];
    let last = 'did not answer';
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const { State } = await container.inspect();
      if (!State.Running) {
        throw new Error(
          State.OOMKilled
            ? `The app ran out of memory while starting (limit: ${spec.memoryMb} MB)`
            : `The app stopped while starting, with exit code ${State.ExitCode}`,
        );
      }
      const probe = await this.#run(container, command).catch(() => undefined); // it may stop in between
      if (probe?.exitCode === 0) return;
      if (probe?.output) last = probe.output;
      await sleep(500);
    }
    const seconds = Math.round(this.#config.healthTimeoutMs / 1000);
    // The usual mistake of a server that Levi did not configure itself.
    const hint = last.includes('ECONNREFUSED') ? `. It must listen on 0.0.0.0 and on the port in the PORT variable (${APP_PORT})` : '';
    throw new Error(`The app was not healthy within ${seconds} seconds: ${spec.healthPath} ${last}${hint}`);
  }

  async #run(container: Docker.Container, command: string[]) {
    const run = await container.exec({ Cmd: command, AttachStdout: true, AttachStderr: true });
    const stream = await run.start({});
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    return { exitCode: (await run.inspect()).ExitCode, output: demux(Buffer.concat(chunks)) };
  }

  async #recentLogs(container: Docker.Container): Promise<string> {
    try {
      return demux(await container.logs({ stdout: true, stderr: true, tail: 50, follow: false }));
    } catch {
      return '';
    }
  }

  /** Calls back whenever an app or Traefik starts, also when Docker restarts it. Ends with the connection. */
  async watchStarts(onStart: (what: 'app' | 'proxy') => void, signal: AbortSignal): Promise<void> {
    const filters = { type: ['container' as const], event: ['start'] };
    const stream = (await this.#docker.getEvents({ filters })) as unknown as Readable;
    const stop = () => stream.destroy();
    signal.addEventListener('abort', stop, { once: true });
    try {
      await new Promise<void>((resolve) => {
        createInterface({ input: stream }).on('line', (line) => {
          const labels = (JSON.parse(line) as { Actor?: { Attributes?: Record<string, string> } }).Actor?.Attributes ?? {};
          if (labels[LABEL] === '1') onStart('app');
          else if (labels['com.docker.compose.service'] === 'traefik') onStart('proxy');
        });
        stream.once('close', resolve).once('end', resolve).once('error', () => resolve());
      });
    } finally {
      signal.removeEventListener('abort', stop);
      stream.destroy();
    }
  }

  /** What the app prints, from a point in time on, until the container stops. */
  async followLogs(id: string, since: string | undefined): Promise<Readable> {
    const options = { follow: true as const, stdout: true, stderr: true, timestamps: true, since: (since ? dockerSince(since) : 0) as number };
    return (await this.#docker.getContainer(id).logs(options)) as unknown as Readable;
  }

  /** Processor time used so far, and the memory in use without what the system could take back at once. */
  async usage(id: string): Promise<{ cpuSeconds: number; memory: number; memoryLimit: number } | undefined> {
    const stats = await this.#docker.getContainer(id).stats({ stream: false, 'one-shot': true });
    const { usage, limit, stats: detail } = stats.memory_stats;
    if (!usage) return undefined; // it has just stopped
    const reclaimable = detail.inactive_file ?? (detail as { total_inactive_file?: number }).total_inactive_file ?? 0;
    return { cpuSeconds: stats.cpu_stats.cpu_usage.total_usage / 1e9, memory: Math.max(0, usage - reclaimable), memoryLimit: limit };
  }

  /** Stops an app, but keeps its container. Docker does not start it again by itself. */
  async pause(deploymentId: string): Promise<void> {
    await this.#stop(this.#docker.getContainer(containerName(deploymentId)));
  }

  /** Starts a paused app again and waits until it answers. False if its container is gone. */
  async resume(spec: AppSpec, signal: AbortSignal): Promise<boolean> {
    const container = this.#docker.getContainer(containerName(spec.deploymentId));
    try {
      await container.start();
    } catch (error) {
      if (isNotFound(error)) return false;
      if ((error as { statusCode?: number }).statusCode !== 304) throw error; // 304: it runs already
    }
    await this.#waitUntilHealthy(container, spec, signal);
    return true;
  }

  /** Whether someone is connected to the app, also without sending anything, as with a WebSocket. */
  async hasVisitors(deploymentId: string): Promise<boolean> {
    const { output } = await this.#run(this.#docker.getContainer(containerName(deploymentId)), ['cat', '/proc/net/tcp', '/proc/net/tcp6']);
    const port = APP_PORT.toString(16).toUpperCase().padStart(4, '0');
    // Columns: number, own address, other address, state. 01 is an open connection.
    return new RegExp(`^\\s*\\d+: [0-9A-F]+:${port} [0-9A-F]+:[0-9A-F]{4} 01 `, 'm').test(output);
  }

  /** Stops with a grace period, then removes. Does nothing if it is already gone. */
  async remove(idOrName: string): Promise<void> {
    const container = this.#docker.getContainer(idOrName);
    let deploymentId: string | undefined;
    try {
      deploymentId = (await container.inspect()).Config.Labels[DEPLOYMENT_LABEL];
    } catch (error) {
      if (isNotFound(error)) return;
      throw error;
    }
    await this.#stopAndRemove(container);
    if (deploymentId) await this.networks.remove(deploymentId);
  }

  async #stopAndRemove(container: Docker.Container): Promise<void> {
    await this.#stop(container);
    await container.remove({ force: true }).catch((error: unknown) => {
      if (!isNotFound(error)) throw error;
    });
  }

  async #stop(container: Docker.Container): Promise<void> {
    await container.stop({ t: 10 }).catch((error: { statusCode?: number }) => {
      if (error.statusCode !== 304 && !isNotFound(error)) throw error; // 304: already stopped
    });
  }

  async removeImage(tag: string): Promise<void> {
    try {
      await this.#docker.getImage(tag).remove();
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  /** Removes images of Levi's builds that lost their tag, for example after an interrupted deployment. */
  async removeUntagged(): Promise<void> {
    await this.#docker.pruneImages({ filters: { dangling: { true: true }, label: { [`${LABEL}=1`]: true } } });
  }

  /** Tags of the images Levi built for deployments. */
  async imageTags(): Promise<Set<string>> {
    const images = await this.#docker.listImages({ filters: { label: [`${LABEL}=1`] } });
    return new Set(images.flatMap((i) => i.RepoTags ?? []));
  }
}
