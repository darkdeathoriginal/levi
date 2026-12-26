import { type Db, deploymentOwners } from '@levi/db';
import { DockerLogParser, type LogLine, LogStore, MetricStore, readTraefikMetrics, type Sample } from '@levi/telemetry';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Config } from './config.ts';
import type { AppContainer, Containers } from './containers.ts';
import { proxyMetrics } from './proxy.ts';

const FLUSH_MS = 500;
const BATCH = 1_000;

interface Owner {
  project: string;
  target: string;
}

/** Brings what the apps print and how much they use to the two stores. */
export class Telemetry {
  readonly #config: Config;
  readonly #db: Db;
  readonly #containers: Containers;
  readonly #signal: AbortSignal;
  readonly #logs: LogStore;
  readonly #metrics: MetricStore;
  readonly #owners = new Map<string, Owner>();
  /** Containers whose output is being read right now. */
  readonly #following = new Map<string, Promise<void>>();

  constructor(config: Config, db: Db, containers: Containers, signal: AbortSignal) {
    this.#config = config;
    this.#db = db;
    this.#containers = containers;
    this.#signal = signal;
    this.#logs = new LogStore(config.logsUrl);
    this.#metrics = new MetricStore(config.metricsUrl);
  }

  async #running(): Promise<(AppContainer & Owner)[]> {
    const running = (await this.#containers.list()).filter((c) => c.running);
    const unknown = running.map((c) => c.deploymentId).filter((id) => !this.#owners.has(id));
    for (const { id, project, target } of await deploymentOwners(this.#db, unknown)) this.#owners.set(id, { project, target });
    const present = new Set(running.map((c) => c.deploymentId));
    for (const id of this.#owners.keys()) if (!present.has(id)) this.#owners.delete(id);
    return running.flatMap((c) => {
      const owner = this.#owners.get(c.deploymentId);
      return owner ? [{ ...c, ...owner }] : [];
    });
  }

  /** Starts reading every container that is not being read yet. A restarted one is picked up again here. */
  async followNew(): Promise<void> {
    for (const container of await this.#running()) {
      if (this.#following.has(container.id)) continue;
      const reading = this.#follow(container)
        .catch((error: Error) => {
          if (!this.#signal.aborted) console.error(`Reading the output of ${container.deploymentId} failed:`, error.message);
        })
        .finally(() => this.#following.delete(container.id));
      this.#following.set(container.id, reading);
    }
  }

  async #follow({ id, project, deploymentId: deployment }: AppContainer & Owner): Promise<void> {
    // Docker keeps the last output itself, so nothing is lost while this worker or the store is down.
    let last = await this.#logs.lastTime(project, deployment);
    const parser = new DockerLogParser();
    let waiting: LogLine[] = [];

    const store = async () => {
      while (waiting.length) {
        const batch = waiting.slice(0, BATCH);
        for (let pause = 1_000; ; pause = Math.min(pause * 2, 60_000)) {
          try {
            await this.#logs.insert(project, batch);
            break;
          } catch (error) {
            this.#signal.throwIfAborted();
            console.error('The log store is not available:', (error as Error).message);
            await sleep(pause, undefined, { signal: this.#signal });
          }
        }
        last = batch.at(-1)!.time;
        waiting = waiting.slice(batch.length);
      }
    };

    const stream = await this.#containers.followLogs(id, last);
    const stop = () => stream.destroy();
    this.#signal.addEventListener('abort', stop, { once: true });
    let ended = false;
    stream.once('close', () => (ended = true)).once('end', () => (ended = true)).once('error', () => (ended = true));
    try {
      // Read what is there, then store it. While the store is slow, nothing is read, so memory stays small.
      while (!ended) {
        let chunk: Buffer | null = null;
        while (waiting.length < BATCH * 5 && (chunk = stream.read() as Buffer | null) !== null) {
          for (const line of parser.push(chunk)) if (!last || line.time > last) waiting.push({ ...line, deployment });
        }
        await store();
        // With more to read, there will be no new "readable" event to wait for.
        if (chunk !== null) continue;
        if (ended) break;
        const pause = new AbortController();
        const changed = AbortSignal.any([pause.signal, this.#signal]);
        await Promise.race([
          once(stream, 'readable', { signal: changed }).then(() => sleep(FLUSH_MS, undefined, { signal: changed })),
          once(stream, 'close', { signal: changed }),
        ]).catch(() => undefined);
        pause.abort();
        this.#signal.throwIfAborted();
      }
      await store();
    } finally {
      this.#signal.removeEventListener('abort', stop);
      stream.destroy();
    }
  }

  /** Takes one set of measurements. */
  async measure(): Promise<void> {
    const running = await this.#running();
    const traffic = readTraefikMetrics(await proxyMetrics(this.#config));
    const samples: Sample[] = [];
    await Promise.all(
      running.map(async ({ id, deploymentId: deployment, project, target }) => {
        const labels = { project, deployment, target };
        const add = (name: string, value: number, extra = {}) => samples.push({ name, labels: { ...labels, ...extra }, value });
        const service = traffic.get(deployment);
        for (const [status, count] of service?.requests ?? []) add('levi_requests_total', count, { status });
        // The label keeps these apart from older counts, which had WebSockets in them. A counter that goes down
        // looks like one that began again at zero, and then all its requests would be counted a second time.
        for (const [le, count] of service?.buckets ?? []) add('levi_request_seconds_bucket', count, { le, protocol: 'http' });
        // It may stop at any moment, which is not worth an error.
        const usage = await this.#containers.usage(id).catch(() => undefined);
        if (!usage) return;
        add('levi_cpu_seconds_total', usage.cpuSeconds);
        add('levi_memory_bytes', usage.memory);
        add('levi_memory_limit_bytes', usage.memoryLimit);
      }),
    );
    await this.#metrics.insert(samples);
  }

  /** Deletes what is stored about a project. */
  async forget(project: string): Promise<void> {
    await Promise.all([this.#logs.forget(project), this.#metrics.forget(project)]);
  }
}
