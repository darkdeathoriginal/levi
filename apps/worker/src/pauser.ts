import { mayPause, wantedDeployments } from '@levi/core';
import { type Db, listAlerts, loadEverything } from '@levi/db';
import { readTraefikMetrics } from '@levi/telemetry';
import type { Config } from './config.ts';
import type { Containers } from './containers.ts';
import type { Control } from './control.ts';
import { proxyMetrics } from './proxy.ts';

interface Seen {
  count: number;
  since: number;
}

/** Notices which apps nobody has visited for a while, and has them paused. */
export class Pauser {
  readonly #config: Config;
  readonly #db: Db;
  readonly #containers: Containers;
  readonly #control: Control;
  /** How many requests each one had, and since when that has not changed. */
  #seen = new Map<string, Seen>();

  constructor(config: Config, db: Db, containers: Containers, control: Control) {
    this.#config = config;
    this.#db = db;
    this.#containers = containers;
    this.#control = control;
  }

  async #counts(): Promise<Map<string, number>> {
    const traffic = readTraefikMetrics(await proxyMetrics(this.#config));
    return new Map([...traffic].map(([id, { requests }]) => [id, [...requests.values()].reduce((a, b) => a + b, 0)]));
  }

  async step(): Promise<void> {
    const running = new Set((await this.#containers.list()).filter((c) => c.running).map((c) => c.deploymentId));
    const counts = await this.#counts();
    const alerts = new Set((await listAlerts(this.#db)).map((a) => a.id));
    const now = Date.now();
    const seen = new Map<string, Seen>();
    for (const project of await loadEverything(this.#db)) {
      if (project.deletedAt) continue;
      for (const d of wantedDeployments(project.deployments, project.productionDeploymentId, project.storage.length > 0)) {
        if (d.pausedAt || !running.has(d.id) || !mayPause(project, d)) continue;
        const count = counts.get(d.id) ?? 0;
        const before = this.#seen.get(d.id);
        const since = before?.count === count ? before.since : now;
        seen.set(d.id, { count, since });
        if (now - since < this.#config.pauseAfterMs) continue;
        // About to go live, or already in trouble: the alert would look solved.
        if (project.requestedDeploymentId === d.id || (d.id === project.productionDeploymentId && alerts.has(`app:${project.id}`))) continue;
        const stillIdle = async () => ((await this.#counts()).get(d.id) ?? 0) === count;
        if (await this.#control.pause(d.id, stillIdle)) seen.delete(d.id);
      }
    }
    this.#seen = seen;
  }

  /** Something other than a visitor uses it, such as a job. */
  touch(deploymentId: string): void {
    const seen = this.#seen.get(deploymentId);
    if (seen) seen.since = Date.now();
  }
}
