import { containerName, type DeploymentState, deploymentHost, imageTag, usesStorage } from '@levi/core';
import { type Db, type Deployment, failedBefore, findLiveHost, type Project, readEnvSnapshot, transition, updateDeployment } from '@levi/db';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { BuildLog } from './build-log.ts';
import { type Builder, buildImage, checkout } from './build.ts';
import type { Config } from './config.ts';
import type { Containers } from './containers.ts';
import type { Control } from './control.ts';
import type { GithubSync } from './github.ts';
import { isNetworkProblem, NetworkProblem, retryNetwork } from './network.ts';
import type { Notifier } from './notifier.ts';
import { diskUsedPercent } from './server-health.ts';

export interface DeployContext {
  config: Config;
  db: Db;
  containers: Containers;
  control: Control;
  github: GithubSync;
  builder: Builder;
  notifier: Notifier;
  /** Aborted when the worker shuts down. */
  signal: AbortSignal;
}

const pageOf = (config: Config, project: Project, deployment: Deployment) =>
  `${config.dashboardUrl}/projects/${project.slug}/deployments/${deployment.id}`;

/** Previews are left out: their pull request shows it. */
export function announceFailure(notifier: Notifier, config: Config, project: Project, deployment: Deployment, error: string): void {
  if (deployment.target !== 'production') return;
  // Only the first line: the others are from the app, and could hold secrets.
  const reason = error.split('\n')[0]!.slice(0, 300);
  const live = project.productionDeploymentId ? ' The version before keeps running.' : '';
  notifier.send(`Levi: a new version of ${project.slug} failed. ${reason}.${live} ${pageOf(config, project, deployment)}`);
}

/** Takes one claimed deployment from checkout to ready or failed. Until it is healthy, nothing live changes. */
export async function deploy(context: DeployContext, project: Project, deployment: Deployment): Promise<void> {
  const { config, db, containers, control, github, builder, notifier } = context;
  const job = new AbortController();
  const signal = AbortSignal.any([context.signal, job.signal]);
  control.inProgress.set(deployment.id, job);
  const jobDir = path.join(config.workDir, 'jobs', deployment.id);
  const log = new BuildLog(db, deployment.id);
  let state: DeploymentState = 'building';
  console.log(`${project.slug}: deploying ${deployment.id} (${deployment.branch})`);

  try {
    await rm(jobDir, { recursive: true, force: true });
    await mkdir(jobDir, { recursive: true, mode: 0o700 });
    if (deployment.attempts > 1) log.line(`Starting again (attempt ${deployment.attempts}): the worker was restarted`);

    const used = await diskUsedPercent(config);
    if (used >= config.diskStopPercent) throw new Error(`The server's disk is ${used}% full. Make room, then deploy again`);

    log.line(`Fetching ${project.repoUrl} (${deployment.commitSha ?? deployment.branch})`);
    const sourceDir = path.join(jobDir, 'source');
    const askToken = () =>
      github.cloneToken(project).catch((error: Error) => {
        throw isNetworkProblem(error.message) ? new NetworkProblem(error.message) : error;
      });
    const token = await retryNetwork(askToken, signal, log.line).catch((error: Error) => {
      signal.throwIfAborted();
      log.line(`No access token (${error.message}); trying without one`);
      return undefined;
    });
    const { commitSha, commitMessage } = await checkout(config, project, deployment, sourceDir, signal, log.line, token);
    await updateDeployment(db, deployment.id, { commitSha, commitMessage });
    log.line(`Commit ${commitSha.slice(0, 7)}: ${commitMessage}`);

    const env = readEnvSnapshot(config.masterKey, deployment);
    const { image, kind } = await builder.use(signal, () =>
      buildImage({ config, project, deployment, env, jobDir, sourceDir, signal, log: log.line }),
    );

    if (!(await transition(db, deployment.id, 'building', 'starting', { image, kind }))) return;
    state = 'starting';
    const built = { ...deployment, image, kind };
    const keepsData = usesStorage(project, deployment);
    let result: { promoted: boolean } | undefined;
    if (keepsData) {
      result = await control.takeOver(built, signal, log.line);
    } else {
      log.line('Starting the app');
      await containers.start(control.spec(project, built), signal);
      result = await control.finishDeployment(built);
    }
    if (!result) {
      await containers.remove(containerName(deployment.id));
      return;
    }
    state = 'ready';
    if (keepsData && !result.promoted) log.line('Ready, but not running: only the live version may use the stored data. It starts when you make it live');
    else log.line(`Ready at ${deploymentHost(project.slug, deployment.id, config.domain)}`);
    if (result.promoted) log.line(`Live at ${await findLiveHost(db, project, config.domain)}`);
    console.log(`${project.slug}: ${deployment.id} is ready${result.promoted ? ' and live' : ''}`);
    if (deployment.target === 'production' && (await failedBefore(db, deployment)))
      notifier.send(`Levi: ${project.slug} deploys again. ${pageOf(config, project, deployment)}`);
  } catch (error) {
    // On shutdown the state is left as it is; the next start picks the deployment up again.
    if (context.signal.aborted) return;
    const message = (error as Error).message;
    console.error(`${project.slug}: ${deployment.id} failed: ${message.split('\n')[0]}`);
    log.line(job.signal.aborted ? message : `Failed: ${message}`);
    const changed = await transition(db, deployment.id, state, job.signal.aborted ? 'canceled' : 'failed', { error: message.slice(0, 4000) });
    if (changed && !job.signal.aborted) announceFailure(notifier, config, project, deployment, message);
    await containers.remove(containerName(deployment.id));
    await containers.removeImage(imageTag(project.slug, deployment.id));
  } finally {
    await log.close();
    await rm(jobDir, { recursive: true, force: true });
    control.inProgress.delete(deployment.id);
    // A deleted project waits for its builds to end.
    if (job.signal.aborted) void control.reconcile().catch(() => undefined);
  }
}
