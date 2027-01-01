import { HEALTH_HEADER, JOB_SECRET, jobHost } from '@levi/core';
import { claimJobs, type Db, type DueJob, findDeployment, finishRun, forgetJobAlerts, JOB_ALERT, readEnvSnapshot, updateAlerts } from '@levi/db';
import http from 'node:http';
import type { Config } from './config.ts';
import type { Notifier } from './notifier.ts';
import { announce } from './server-health.ts';

/** Opens the addresses of jobs when their time has come, and warns when one fails. */
export class JobRunner {
  readonly #config: Config;
  readonly #db: Db;
  readonly #notifier: Notifier;
  readonly #signal: AbortSignal;
  /** Starts the app first if it is paused. */
  readonly #wake: (deploymentId: string) => Promise<void>;
  readonly #running = new Set<string>();

  constructor(config: Config, db: Db, notifier: Notifier, signal: AbortSignal, wake: (deploymentId: string) => Promise<void>) {
    this.#wake = wake;
    this.#config = config;
    this.#db = db;
    this.#notifier = notifier;
    this.#signal = signal;
  }

  /** Starts what is due. It does not wait for the end, because one slow job must not delay the others. */
  async step(): Promise<void> {
    await forgetJobAlerts(this.#db);
    for (const due of await claimJobs(this.#db, this.#running)) {
      this.#running.add(due.job.id);
      this.#run(due)
        .catch((error: Error) => {
          if (!this.#signal.aborted) console.error(`${due.project.slug}: the job ${due.job.path} could not be noted:`, error.message);
        })
        .finally(() => this.#running.delete(due.job.id));
    }
  }

  async #run({ job, project, run }: DueJob): Promise<void> {
    const live = project.productionDeploymentId ? await findDeployment(this.#db, project.productionDeploymentId) : undefined;
    const call = (id: string, secret: string | undefined) =>
      this.#wake(id).then(
        () => open(this.#config, id, job.path, secret, this.#signal),
        () => 'the app was paused, and did not start',
      );
    const error = live ? await call(live.id, readEnvSnapshot(this.#config.masterKey, live)[JOB_SECRET]) : 'the project has no live version yet';
    // The next start of the worker notes this run as interrupted.
    if (this.#signal.aborted) return;
    await finishRun(this.#db, run, error);
    const id = JOB_ALERT + job.id;
    // Whoever started it by hand sees the result already.
    if (error && run.isManual) return;
    const link = `${this.#config.dashboardUrl}/projects/${project.slug}/settings#jobs`;
    const alerts = error ? [{ id, message: `The job ${job.path} of ${project.slug} failed: ${error}`, link }] : [];
    const { added, solved } = await updateAlerts(this.#db, alerts, (known) => known === id);
    announce(this.#notifier, added, solved);
  }
}

/** Opens an address of a live app, and waits for the whole answer. Returns what went wrong, or null. */
function open(config: Config, deploymentId: string, path: string, secret: string | undefined, signal: AbortSignal): Promise<string | null> {
  if (secret && !/^[\x20-\x7e]+$/.test(secret)) return Promise.resolve(`the value of ${JOB_SECRET} has characters that cannot be sent`);
  return new Promise((resolve) => {
    const { hostname, port } = config.proxyUrl;
    const headers = { host: jobHost(deploymentId), 'user-agent': 'Levi-Jobs/1.0', ...(secret ? { authorization: `Bearer ${secret}` } : {}) };
    const request = http.get({ hostname, port, path, headers, agent: false, signal }, (response) => {
      const status = response.statusCode!;
      response.on('error', () => undefined);
      response.on('close', () => {
        if (!response.complete) resolve('the app broke off its answer');
        else if (status === 502 || status === 504) resolve(`the app does not answer (status ${status})`);
        else if (!response.headers[HEALTH_HEADER.toLowerCase()]) resolve('the app could not be reached');
        else resolve(status >= 200 && status < 300 ? null : `the app answered with status ${status}`);
      });
      response.resume();
    });
    const timer = setTimeout(() => {
      resolve(`it was not finished after ${Math.round(config.jobTimeoutMs / 1_000)} seconds`);
      request.destroy();
    }, config.jobTimeoutMs);
    request.on('close', () => clearTimeout(timer));
    request.on('error', (error: NodeJS.ErrnoException) => resolve(error.code === 'ECONNREFUSED' ? "Levi's proxy does not answer" : 'the connection to the app broke off'));
  });
}
