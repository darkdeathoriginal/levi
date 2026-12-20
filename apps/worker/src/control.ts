import { imagesToKeep, isMoving, renderRoutes, wantedDeployments } from '@levi/core';
import {
  canceledInProgress,
  CANCELED,
  createDeployment,
  type Db,
  type Deployment,
  failPromotion,
  finishPromotion,
  loadEverything,
  markReady,
  pendingPromotions,
  type Project,
  type ProjectWithDeployments,
  readEnvSnapshot,
  removeProject,
  updateDeployment,
} from '@levi/db';
import type { Config } from './config.ts';
import type { AppSpec, Containers } from './containers.ts';
import { publishRoutes } from './proxy.ts';
import type { Telemetry } from './telemetry.ts';

/**
 * Makes the running containers and routes match the database. Every change of what is live goes
 * through here, one at a time, and always in this order: start new, switch routes, stop old.
 */
export class Control {
  readonly #config: Config;
  readonly #db: Db;
  readonly #containers: Containers;
  readonly #telemetry: Telemetry;
  readonly #signal: AbortSignal;
  /** When each replaced container was first seen as no longer needed. */
  readonly #retired = new Map<string, number>();
  readonly #warned = new Set<string>();
  /** Deployments this worker is building right now. */
  readonly inProgress = new Map<string, AbortController>();
  #queue: Promise<unknown> = Promise.resolve();
  #drainTimer: NodeJS.Timeout | undefined;

  constructor(config: Config, db: Db, containers: Containers, telemetry: Telemetry, signal: AbortSignal) {
    this.#config = config;
    this.#db = db;
    this.#containers = containers;
    this.#telemetry = telemetry;
    this.#signal = signal;
  }

  #exclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(() => {
      this.#signal.throwIfAborted();
      return task();
    });
    this.#queue = result.catch(() => undefined);
    return result;
  }

  spec(project: Project, deployment: Deployment): AppSpec {
    if (!deployment.image || !deployment.kind) throw new Error(`Deployment ${deployment.id} has no image`);
    return {
      deploymentId: deployment.id,
      image: deployment.image,
      kind: deployment.kind,
      env: readEnvSnapshot(this.#config.masterKey, deployment),
      memoryMb: project.memoryMb,
      healthPath: project.healthPath,
    };
  }

  /** Makes a healthy new deployment available. Undefined if its project was deleted meanwhile. */
  finishDeployment(deployment: Deployment): Promise<{ promoted: boolean } | undefined> {
    return this.#exclusive(async () => {
      const result = await markReady(this.#db, deployment, this.#publish);
      // Only clean-up is left. If it fails, the next run repeats it.
      await this.#sync().catch((error: Error) => console.error('Clean-up is delayed:', error.message));
      return result;
    });
  }

  /** Not exclusive: a cancel must not wait for another app to start. */
  async applyCancellations(): Promise<void> {
    for (const id of await canceledInProgress(this.#db)) this.inProgress.get(id)?.abort(new Error(CANCELED));
  }

  /** Carries out requested promotions, then repairs whatever differs from the database. */
  reconcile(): Promise<void> {
    return this.#exclusive(async () => {
      for (const { project, target } of await pendingPromotions(this.#db)) {
        try {
          const running = await this.#runningIds();
          if (!running.has(target.id)) await this.#containers.start(this.spec(project, target), this.#signal);
          await finishPromotion(this.#db, project.id, target, this.#publish);
          console.log(`${project.slug}: production is now ${target.id}`);
        } catch (error) {
          this.#signal.throwIfAborted();
          await failPromotion(this.#db, project.id, target, (error as Error).message);
          console.error(`${project.slug}: ${target.id} could not go live:`, (error as Error).message);
        }
      }
      await this.#sync();
    });
  }

  readonly #publish = (everything: ProjectWithDeployments[]): Promise<void> =>
    publishRoutes(this.#config, renderRoutes(everything.filter((p) => !p.deletedAt), this.#config));

  async #runningIds(): Promise<Set<string>> {
    return new Set((await this.#containers.list()).filter((c) => c.running).map((c) => c.deploymentId));
  }

  async #sync(): Promise<void> {
    const everything = await loadEverything(this.#db);
    const active = everything.filter((p) => !p.deletedAt);
    const wanted = new Set<string>();

    const running = await this.#runningIds();
    const tags = await this.#containers.imageTags();
    for (const project of active) {
      for (const deployment of wantedDeployments(project.deployments, project.productionDeploymentId)) {
        wanted.add(deployment.id);
        // Without an image, a new build of the same commit is on its way, or has failed.
        if (running.has(deployment.id) || !deployment.image) continue;
        if (!tags.has(deployment.image)) {
          await this.#rebuild(project, deployment);
          continue;
        }
        console.log(`${project.slug}: ${deployment.id} should be running; starting it`);
        try {
          await this.#containers.start(this.spec(project, deployment), this.#signal);
        } catch (error) {
          this.#signal.throwIfAborted();
          console.error(`${project.slug}: ${deployment.id} did not start:`, (error as Error).message);
        }
      }
    }

    await this.#publish(everything);
    await this.#stopUnneeded(everything.flatMap((p) => p.deployments), wanted);

    for (const project of active) {
      const keep = imagesToKeep(project.deployments, project.productionDeploymentId, this.#config.keepImages);
      if (project.requestedDeploymentId) keep.add(project.requestedDeploymentId);
      for (const d of project.deployments) {
        // A container that is still finishing requests keeps its image until the next run.
        if (d.state !== 'ready' || !d.image || keep.has(d.id) || !tags.has(d.image) || this.#isDraining(d.id)) continue;
        await this.#containers.removeImage(d.image);
        await updateDeployment(this.#db, d.id, { image: null });
      }
    }

    for (const project of everything.filter((p) => p.deletedAt)) {
      const busy = project.deployments.filter((d) => this.inProgress.has(d.id));
      for (const d of busy) this.inProgress.get(d.id)!.abort(new Error('The project was deleted'));
      if (busy.length || project.deployments.some((d) => this.#isDraining(d.id))) continue;
      for (const d of project.deployments) if (d.image && tags.has(d.image)) await this.#containers.removeImage(d.image);
      try {
        await this.#telemetry.forget(project.id);
      } catch (error) {
        // The project stays until everything about it can be deleted. The next run tries again.
        console.error(`${project.slug}: deleting its logs failed:`, (error as Error).message);
        continue;
      }
      await removeProject(this.#db, project.id);
      console.log(`${project.slug}: deleted`);
    }
  }

  /** The image is gone, for example after a backup was restored on a new server. Git still has the code. */
  async #rebuild(project: ProjectWithDeployments, deployment: Deployment): Promise<void> {
    await updateDeployment(this.#db, deployment.id, { image: null });
    // A fork's code needs a new approval, and newer work on the branch makes this one pointless.
    const newer = project.deployments.some((d) => d.branch === deployment.branch && d.number > deployment.number && isMoving(d.state));
    if (deployment.forkPull !== null || newer) return;
    console.log(`${project.slug}: the image of ${deployment.id} is gone; building its commit again`);
    await createDeployment(this.#db, this.#config.masterKey, project, {
      branch: deployment.branch,
      commitSha: deployment.commitSha ?? undefined,
      commitMessage: deployment.commitMessage ?? undefined,
    });
  }

  readonly #isDraining = (deploymentId: string) => this.#retired.has(deploymentId);

  async #stopUnneeded(deployments: Deployment[], wanted: Set<string>): Promise<void> {
    const states = new Map(deployments.map((d) => [d.id, d.state]));
    const now = Date.now();
    const present = await this.#containers.list();
    let next: number | undefined;

    for (const { id, deploymentId, running } of present) {
      const state = states.get(deploymentId);
      if (state === undefined) {
        // Never delete what this database does not know: it may be the wrong database.
        if (!this.#warned.has(id)) console.warn(`Container ${id.slice(0, 12)} belongs to unknown deployment ${deploymentId}`);
        this.#warned.add(id);
        continue;
      }
      if (wanted.has(deploymentId) || state === 'starting') {
        this.#retired.delete(deploymentId);
        continue;
      }
      const since = this.#retired.get(deploymentId) ?? now;
      const left = since + this.#config.drainMs - now;
      if (running && left > 0) {
        this.#retired.set(deploymentId, since);
        next = Math.min(next ?? left, left);
      } else {
        await this.#containers.remove(id);
        this.#retired.delete(deploymentId);
      }
    }
    const ids = new Set(present.map((c) => c.deploymentId));
    for (const id of this.#retired.keys()) if (!ids.has(id)) this.#retired.delete(id);

    clearTimeout(this.#drainTimer);
    if (next !== undefined) {
      this.#drainTimer = setTimeout(() => {
        this.reconcile().catch((error: Error) => console.error('Clean-up failed:', error.message));
      }, next + 50);
    }
  }
}
