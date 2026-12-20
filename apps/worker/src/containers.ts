import { APP_PORT, containerName, type EnvVars, type RuntimeKind } from '@levi/core';
import Docker from 'dockerode';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Config } from './config.ts';

const LABEL = 'levi.managed';
const DEPLOYMENT_LABEL = 'levi.deployment';

export interface AppContainer {
  id: string;
  deploymentId: string;
  running: boolean;
}

export interface AppSpec {
  deploymentId: string;
  image: string;
  kind: RuntimeKind;
  env: EnvVars;
  memoryMb: number;
  healthPath: string;
}

/** Calls the app on its network address, so a server that only listens on localhost does not pass. */
const PROBE_SCRIPT = `
fetch('http://' + require('os').hostname() + ':${APP_PORT}' + process.argv[1], { redirect: 'manual', signal: AbortSignal.timeout(15000) })
  .then((r) => { console.log('answered with status ' + r.status); process.exit(r.status < 500 ? 0 : 1); })
  .catch((e) => { console.log('did not answer (' + (e.cause?.code ?? e.name) + ')'); process.exit(1); });`;

export const isNotFound = (error: unknown) => (error as { statusCode?: number }).statusCode === 404;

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
  readonly #docker = new Docker();
  readonly #config: Config;

  constructor(config: Config) {
    this.#config = config;
  }

  async list(): Promise<AppContainer[]> {
    const all = await this.#docker.listContainers({ all: true, filters: { label: [`${LABEL}=1`, DEPLOYMENT_LABEL] } });
    return all.map((c) => ({ id: c.Id, deploymentId: c.Labels[DEPLOYMENT_LABEL]!, running: c.State === 'running' }));
  }

  /** Starts a container and waits until it answers. If it never does, it is removed again. */
  async start(spec: AppSpec, signal: AbortSignal): Promise<void> {
    const name = containerName(spec.deploymentId);
    await this.remove(name);
    const memory = (spec.kind === 'static' ? 128 : spec.memoryMb) * 1024 * 1024;
    const container = await this.#docker.createContainer({
      name,
      Image: spec.image,
      Env: Object.entries({ ...spec.env, PORT: String(APP_PORT), HOSTNAME: '0.0.0.0' }).map(([k, v]) => `${k}=${v}`),
      Labels: { [LABEL]: '1', [DEPLOYMENT_LABEL]: spec.deploymentId },
      HostConfig: {
        NetworkMode: this.#config.appsNetwork,
        Memory: memory,
        MemorySwap: memory,
        NanoCpus: 1_000_000_000,
        PidsLimit: 256,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges'],
        Init: true,
        LogConfig: { Type: 'json-file', Config: { 'max-size': '10m', 'max-file': '3' } },
      },
    });
    try {
      await container.start();
      await this.#waitUntilHealthy(container, spec, signal);
      // Only now: a crash during start should show as a crash, not as a restart loop.
      await container.update({ RestartPolicy: { Name: 'unless-stopped' } });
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
    throw new Error(`The app was not healthy within ${seconds} seconds: ${spec.healthPath} ${last}`);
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

  /** Stops with a grace period, then removes. Does nothing if it is already gone. */
  async remove(idOrName: string): Promise<void> {
    const container = this.#docker.getContainer(idOrName);
    try {
      await container.stop({ t: 10 });
    } catch (error) {
      if (isNotFound(error)) return;
      if ((error as { statusCode?: number }).statusCode !== 304) throw error; // 304: already stopped
    }
    await container.remove({ force: true });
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
