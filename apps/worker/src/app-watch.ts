import { type Watched, watch } from '@levi/core';
import { type Db, listAlerts, loadEverything, type ServerAlert, updateAlerts } from '@levi/db';
import type { Config } from './config.ts';
import type { Containers } from './containers.ts';
import type { Notifier } from './notifier.ts';
import { announce } from './server-health.ts';
import { askApp } from './proxy.ts';

const PREFIX = 'app:';
const PROXY = `${PREFIX}proxy`;

/** Notices when a live app stops answering or keeps crashing. Previews are not watched. */
export class AppWatch {
  readonly #config: Config;
  readonly #db: Db;
  readonly #containers: Containers;
  readonly #notifier: Notifier;
  /** By deployment, so that a new version starts without the past of the old one. */
  #states = new Map<string, Watched>();

  constructor(config: Config, db: Db, containers: Containers, notifier: Notifier) {
    this.#config = config;
    this.#db = db;
    this.#containers = containers;
    this.#notifier = notifier;
  }

  async check(): Promise<void> {
    const known = new Map((await listAlerts(this.#db)).filter((a) => a.id.startsWith(PREFIX)).map((a) => [a.id, a.message]));
    const live = (await loadEverything(this.#db)).flatMap((project) => {
      const deployment = project.deployments.find((d) => d.id === project.productionDeploymentId);
      // A paused one does not answer, and should not be started by this.
      return deployment && !deployment.pausedAt && !project.deletedAt ? [{ project, deployment }] : [];
    });
    const restarts = await this.#containers.restarts(live.map((l) => l.deployment.id));
    const answers = await Promise.all(
      live.map(({ project, deployment }) => askApp(this.#config, deployment.id, deployment.kind === 'static' ? '/__levi/health' : project.healthPath)),
    );

    const states = new Map<string, Watched>();
    const alerts: ServerAlert[] = [];
    const times = { afterMs: this.#config.alertAfterMs, settleMs: this.#config.alertAfterMs / 2 };
    const at = Date.now();
    const look = (id: string, key: string, name: string, problem: string | undefined, count: number, link?: string) => {
      const { state, warning } = watch(this.#states.get(key), { at, problem, restarts: count }, known.get(id), times);
      states.set(key, state);
      if (warning) alerts.push({ id, message: warning === known.get(id) ? warning : `${name} ${warning}`, link });
    };

    // Without the proxy nothing answers, and one message about that is enough.
    const noProxy = live.length > 0 && answers.every((a) => a === 'no proxy');
    look(PROXY, PROXY, 'Every app', noProxy ? "Levi's proxy does not answer" : undefined, 0);
    for (const [i, { project, deployment }] of live.entries()) {
      const id = PREFIX + project.id;
      const answer = answers[i]!;
      if (answer === 'no proxy' || answer === 'no route') {
        // Nothing can be said about the app itself, so everything stays as it is.
        const before = this.#states.get(deployment.id);
        if (before) states.set(deployment.id, before);
        if (known.has(id)) alerts.push({ id, message: known.get(id)! });
        continue;
      }
      const link = `${this.#config.dashboardUrl}/projects/${project.slug}/logs`;
      look(id, deployment.id, project.slug, answer.problem, restarts.get(deployment.id) ?? 0, link);
    }
    this.#states = states;

    const { added, solved } = await updateAlerts(this.#db, alerts, (id) => id.startsWith(PREFIX));
    // The app of a deleted project is not well again, only gone.
    const present = new Set([PROXY, ...live.map((l) => PREFIX + l.project.id)]);
    announce(this.#notifier, added, solved.filter((s) => present.has(s.id)));
  }
}
