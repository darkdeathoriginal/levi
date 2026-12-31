import { containerName, folderPath, imagesToKeep, isMoving, renderRoutes, usesStorage, volumeName, wantedDeployments } from '@levi/core';
import {
  canceledInProgress,
  CANCELED,
  createDeployment,
  type Db,
  type Deployment,
  failPromotion,
  finishPromotion,
  goesLive,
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
import type { AppContainer, AppSpec, Containers } from './containers.ts';
import { publishRoutes } from './proxy.ts';
import type { Telemetry } from './telemetry.ts';

/**
 * Makes the running containers and routes match the database. Every change of what is live goes
 * through here, one at a time, and always in this order: start new, switch routes, stop old.
 * An app that keeps data is the exception: two versions could spoil it, so the old one stops first.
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
  /** Tried to give these a network of their own. Not again and again if it does not work. */
  readonly #moved = new Set<string>();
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
      storage:
        usesStorage(project, deployment) && deployment.kind === 'server'
          ? project.storage.map((folder) => ({
              volume: volumeName(project.id, folder),
              path: folderPath(project.rootDir, folder),
              labels: { 'levi.data': '1', 'levi.project': project.slug, 'levi.folder': folder },
            }))
          : [],
    };
  }

  /** Starts a version. If it uses the stored data, every other version that could be using it stops first. */
  async #start(project: ProjectWithDeployments, deployment: Deployment, signal: AbortSignal): Promise<void> {
    const spec = this.spec(project, deployment);
    if (usesStorage(project, deployment)) {
      await this.#containers.prepareStorage(spec);
      const others = new Set(project.deployments.filter((d) => d.target === 'production' && d.id !== deployment.id).map((d) => d.id));
      for (const c of await this.#containers.list()) if (others.has(c.deploymentId)) await this.#containers.remove(c.id);
    }
    await this.#containers.start(spec, signal);
  }

  /** After a failed switch of an app that keeps data. If this fails too, the next run tries again. */
  async #bringBack(project: ProjectWithDeployments): Promise<void> {
    const live = project.deployments.find((d) => d.id === project.productionDeploymentId);
    if (!live?.image || (await this.#runningIds()).has(live.id)) return;
    await this.#start(project, live, this.#signal).catch((error: Error) => {
      console.error(`${project.slug}: ${live.id} did not come back yet:`, error.message);
    });
  }

  /**
   * The last steps of a deployment whose app keeps data. If it goes live, it takes the place of the running
   * version. Otherwise it does not run at all until someone makes it live.
   */
  takeOver(deployment: Deployment, signal: AbortSignal, log: (line: string) => void): Promise<{ promoted: boolean } | undefined> {
    return this.#exclusive(async () => {
      signal.throwIfAborted();
      const project = (await loadEverything(this.#db)).find((p) => p.id === deployment.projectId && !p.deletedAt);
      if (!project) return undefined;
      const current = project.deployments.find((d) => d.id === project.productionDeploymentId);
      const starts = goesLive(project, deployment, current);
      let result: { promoted: boolean } | undefined;
      try {
        if (starts) {
          log(current ? 'Starting the app in place of the running version, because only one may use the stored data' : 'Starting the app');
          await this.#start(project, deployment, signal);
        }
        result = await markReady(this.#db, deployment, this.#publish);
      } catch (error) {
        if (starts) {
          await this.#containers.remove(containerName(deployment.id));
          log('Bringing the previous version back');
          await this.#bringBack(project);
        }
        throw error;
      }
      // This also puts things right if the project's settings changed a moment ago.
      await this.#sync().catch((error: Error) => console.error('Clean-up is delayed:', error.message));
      return result;
    });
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
      for (const { project: { id }, target } of await pendingPromotions(this.#db)) {
        const project = (await loadEverything(this.#db)).find((p) => p.id === id);
        if (!project) continue;
        try {
          const running = await this.#runningIds();
          // It may still run without the data, from before the project kept any.
          const withoutData = usesStorage(project, target) && target.id !== project.productionDeploymentId;
          if (!running.has(target.id) || withoutData) await this.#start(project, target, this.#signal);
          await finishPromotion(this.#db, project.id, target, this.#publish);
          console.log(`${project.slug}: production is now ${target.id}`);
        } catch (error) {
          this.#signal.throwIfAborted();
          if (usesStorage(project, target)) await this.#bringBack(project);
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
    // Before the database: a version may start meanwhile, and its container must not look like one of a build.
    const present: AppContainer[] = [];
    for (const c of await this.#containers.list()) {
      // Apart from builds, only this queue replaces containers, so nothing is working on it now.
      if (c.leftover && !this.inProgress.has(c.deploymentId)) await this.#containers.remove(c.id);
      else if (!c.leftover) present.push(c);
    }
    await this.#containers.networks.connectProxy();
    const everything = await loadEverything(this.#db);
    const active = everything.filter((p) => !p.deletedAt);
    const wanted = new Set<string>();

    const running = new Set(present.filter((c) => c.running).map((c) => c.deploymentId));
    const shared = new Set(present.filter((c) => c.running && !c.isolated).map((c) => c.deploymentId));
    const tags = await this.#containers.imageTags();
    for (const project of active) {
      for (const deployment of wantedDeployments(project.deployments, project.productionDeploymentId, project.storage.length > 0)) {
        wanted.add(deployment.id);
        // Without an image, a new build of the same commit is on its way, or has failed.
        const moves = shared.has(deployment.id) && !this.#moved.has(deployment.id);
        if ((running.has(deployment.id) && !moves) || !deployment.image) continue;
        if (moves) this.#moved.add(deployment.id);
        // It runs, so its image is only missing by name.
        if (moves && !tags.has(deployment.image)) continue;
        if (!tags.has(deployment.image)) {
          await this.#rebuild(project, deployment);
          continue;
        }
        console.log(`${project.slug}: ${deployment.id} ${moves ? 'gets a network of its own' : 'should be running; starting it'}`);
        try {
          await this.#start(project, deployment, this.#signal);
        } catch (error) {
          this.#signal.throwIfAborted();
          console.error(`${project.slug}: ${deployment.id} did not start:`, (error as Error).message);
        }
      }
    }

    await this.#publish(everything);
    await this.#stopUnneeded(present, everything.flatMap((p) => p.deployments), wanted);
    await this.#containers.networks.removeUnused(new Set([...present.map((c) => c.deploymentId), ...wanted, ...this.inProgress.keys()]));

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

  async #stopUnneeded(present: AppContainer[], deployments: Deployment[], wanted: Set<string>): Promise<void> {
    const states = new Map(deployments.map((d) => [d.id, d.state]));
    const now = Date.now();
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
