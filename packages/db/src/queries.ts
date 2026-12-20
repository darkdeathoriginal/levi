import {
  assertBranch,
  assertEnvName,
  assertProjectSlug,
  assertRepoUrl,
  canTransition,
  decrypt,
  type DeploymentState,
  encrypt,
  type EnvVars,
  isFinished,
  newDeploymentId,
  normalizeRootDir,
  pausesAutoPromote,
  shouldAutoPromote,
} from '@levi/core';
import { and, asc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from './index.ts';
import { buildLogChunks, deployments, envVars, projects } from './schema.ts';

export type Project = typeof projects.$inferSelect;
export type Deployment = typeof deployments.$inferSelect;
export type EnvTarget = 'production' | 'preview';

/** The worker listens on this channel, so it reacts at once instead of at its next poll. */
export const WAKE_CHANNEL = 'levi_wake';
const wakeWorker = (db: Pick<Db, 'execute'>) => db.execute(sql`select pg_notify(${WAKE_CHANNEL}, '')`);

const envContext = (projectId: string, target: EnvTarget, name: string) => `env:${projectId}:${target}:${name}`;
const snapshotContext = (deploymentId: string) => `snapshot:${deploymentId}`;

type OptionalSettings =
  | 'productionBranch'
  | 'rootDir'
  | 'installCommand'
  | 'buildCommand'
  | 'outputDir'
  | 'nodeVersion'
  | 'healthPath'
  | 'memoryMb';
export type NewProject = Pick<Project, 'slug' | 'repoUrl'> & Partial<Pick<Project, OptionalSettings>>;

export async function createProject(
  db: Db,
  input: NewProject,
  options: { allowFileRepos?: boolean } = {},
): Promise<Project> {
  assertProjectSlug(input.slug);
  assertRepoUrl(input.repoUrl, options.allowFileRepos);
  if (input.productionBranch !== undefined) assertBranch(input.productionBranch);
  if (input.healthPath !== undefined && !input.healthPath.startsWith('/')) {
    throw new Error('The health path must start with /');
  }
  const [project] = await db
    .insert(projects)
    .values({
      ...input,
      rootDir: normalizeRootDir(input.rootDir ?? ''),
      outputDir: normalizeRootDir(input.outputDir ?? '') || null,
    })
    .returning();
  return project!;
}

export async function findProject(db: Db, slug: string): Promise<Project | undefined> {
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.slug, slug), isNull(projects.deletedAt)));
  return project;
}

export async function setEnvVar(
  db: Db,
  key: Buffer,
  projectId: string,
  target: EnvTarget,
  name: string,
  value: string,
): Promise<void> {
  assertEnvName(name);
  const encrypted = encrypt(key, envContext(projectId, target, name), value);
  await db
    .insert(envVars)
    .values({ projectId, target, name, value: encrypted })
    .onConflictDoUpdate({
      target: [envVars.projectId, envVars.target, envVars.name],
      set: { value: encrypted, updatedAt: new Date() },
    });
}

/** Queues a deployment. Older ones still waiting on the same branch are canceled: only the newest matters. */
export async function createDeployment(
  db: Db,
  key: Buffer,
  project: Pick<Project, 'id'>,
  input: { branch?: string; commitSha?: string } = {},
): Promise<Deployment> {
  if (input.commitSha && !/^[0-9a-f]{40}$/.test(input.commitSha)) {
    throw new Error('A commit must be a full 40-character SHA');
  }
  return db.transaction(async (tx) => {
    // The row lock keeps deployment numbers in order within a project.
    const [current] = await tx
      .select()
      .from(projects)
      .where(and(eq(projects.id, project.id), isNull(projects.deletedAt)))
      .for('update');
    if (!current) throw new Error('The project no longer exists');
    const branch = input.branch ?? current.productionBranch;
    assertBranch(branch);
    const target: EnvTarget = branch === current.productionBranch ? 'production' : 'preview';

    const env: EnvVars = {};
    const rows = await tx
      .select()
      .from(envVars)
      .where(and(eq(envVars.projectId, current.id), eq(envVars.target, target)));
    for (const row of rows) env[row.name] = decrypt(key, envContext(current.id, target, row.name), row.value);

    await tx
      .update(deployments)
      .set({ state: 'canceled', error: 'A newer deployment replaced this one', finishedAt: new Date() })
      .where(
        and(eq(deployments.projectId, current.id), eq(deployments.branch, branch), eq(deployments.state, 'queued')),
      );

    const id = newDeploymentId();
    const [deployment] = await tx
      .insert(deployments)
      .values({
        id,
        projectId: current.id,
        branch,
        commitSha: input.commitSha ?? null,
        envSnapshot: encrypt(key, snapshotContext(id), JSON.stringify(env)),
      })
      .returning();
    await wakeWorker(tx);
    return deployment!;
  });
}

export const readEnvSnapshot = (key: Buffer, deployment: Pick<Deployment, 'id' | 'envSnapshot'>) =>
  JSON.parse(decrypt(key, snapshotContext(deployment.id), deployment.envSnapshot)) as EnvVars;

export async function findDeployment(db: Db, id: string): Promise<Deployment | undefined> {
  const [deployment] = await db.select().from(deployments).where(eq(deployments.id, id));
  return deployment;
}

/** Takes the oldest queued deployment. SKIP LOCKED lets several build slots ask at the same time. */
export async function claimDeployment(db: Db): Promise<{ deployment: Deployment; project: Project } | undefined> {
  return db.transaction(async (tx) => {
    const [next] = await tx
      .select({ id: deployments.id })
      .from(deployments)
      .innerJoin(projects, eq(projects.id, deployments.projectId))
      .where(and(eq(deployments.state, 'queued'), isNull(projects.deletedAt)))
      .orderBy(asc(deployments.number))
      .limit(1)
      .for('update', { of: deployments, skipLocked: true });
    if (!next) return undefined;
    const [deployment] = await tx
      .update(deployments)
      .set({ state: 'building', startedAt: new Date(), attempts: sql`${deployments.attempts} + 1` })
      .where(eq(deployments.id, next.id))
      .returning();
    const [project] = await tx.select().from(projects).where(eq(projects.id, deployment!.projectId));
    return { deployment: deployment!, project: project! };
  });
}

type DeploymentChanges = Partial<Pick<Deployment, 'commitSha' | 'commitMessage' | 'image' | 'kind' | 'error'>>;

export async function updateDeployment(db: Db, id: string, changes: DeploymentChanges): Promise<void> {
  await db.update(deployments).set(changes).where(eq(deployments.id, id));
}

/** Moves a deployment only if it is still in `from`. Returns false if something else moved it first. */
export async function transition(
  db: Pick<Db, 'update'>,
  id: string,
  from: DeploymentState,
  to: DeploymentState,
  changes: DeploymentChanges = {},
): Promise<boolean> {
  if (!canTransition(from, to)) throw new Error(`A deployment cannot go from ${from} to ${to}`);
  const rows = await db
    .update(deployments)
    .set({ ...changes, state: to, ...(isFinished(to) ? { finishedAt: new Date() } : {}) })
    .where(and(eq(deployments.id, id), eq(deployments.state, from)))
    .returning({ id: deployments.id });
  return rows.length === 1;
}

async function currentProduction(db: Pick<Db, 'select'>, project: Project): Promise<Deployment | undefined> {
  if (!project.productionDeploymentId) return undefined;
  const [current] = await db.select().from(deployments).where(eq(deployments.id, project.productionDeploymentId));
  return current;
}

/**
 * Switches traffic to the state that is about to be committed. Nobody sees "ready" or "live" before it
 * is true, and if the switch fails, the database keeps the old state.
 */
export type BeforeCommit = (next: ProjectWithDeployments[]) => Promise<void>;

/** Marks a healthy deployment ready and, when the rules allow, makes it production in the same step. */
export async function markReady(
  db: Db,
  deployment: Deployment,
  beforeCommit: BeforeCommit,
): Promise<{ promoted: boolean } | undefined> {
  return db.transaction(async (tx) => {
    const [project] = await tx.select().from(projects).where(eq(projects.id, deployment.projectId)).for('update');
    if (!project || project.deletedAt) return undefined;
    if (!(await transition(tx, deployment.id, 'starting', 'ready'))) return undefined;
    const promoted = shouldAutoPromote(project, deployment, await currentProduction(tx, project));
    if (promoted) {
      await tx.update(projects).set({ productionDeploymentId: deployment.id }).where(eq(projects.id, project.id));
    }
    await beforeCommit(await readEverything(tx));
    return { promoted };
  });
}

/** Asks the worker to make a finished deployment live. Used for both promote and rollback. */
export async function requestPromotion(db: Db, projectId: string, deploymentId: string): Promise<void> {
  const target = await findDeployment(db, deploymentId);
  if (target?.projectId !== projectId) throw new Error('This project has no such deployment');
  if (target.state !== 'ready') throw new Error(`Only a ready deployment can go live; this one is ${target.state}`);
  await db
    .update(projects)
    .set({ requestedDeploymentId: deploymentId, requestError: null })
    .where(eq(projects.id, projectId));
  await wakeWorker(db);
}

export async function pendingPromotions(db: Db): Promise<{ project: Project; target: Deployment }[]> {
  return db
    .select({ project: projects, target: deployments })
    .from(projects)
    .innerJoin(deployments, eq(deployments.id, projects.requestedDeploymentId))
    .where(isNull(projects.deletedAt));
}

/** Makes the requested deployment production, unless a different one was requested in the meantime. */
export async function finishPromotion(
  db: Db,
  projectId: string,
  target: Deployment,
  beforeCommit: BeforeCommit,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [project] = await tx.select().from(projects).where(eq(projects.id, projectId)).for('update');
    if (!project || project.deletedAt || project.requestedDeploymentId !== target.id) return;
    const pause = pausesAutoPromote(target, await currentProduction(tx, project));
    await tx
      .update(projects)
      .set({
        requestedDeploymentId: null,
        requestError: null,
        productionDeploymentId: target.id,
        ...(pause ? { autoPromote: false } : {}),
      })
      .where(eq(projects.id, projectId));
    await beforeCommit(await readEverything(tx));
  });
}

export async function failPromotion(db: Db, projectId: string, target: Deployment, error: string): Promise<void> {
  await db
    .update(projects)
    .set({ requestedDeploymentId: null, requestError: error })
    .where(and(eq(projects.id, projectId), eq(projects.requestedDeploymentId, target.id)));
}

export async function setAutoPromote(db: Db, projectId: string, autoPromote: boolean): Promise<void> {
  await db.update(projects).set({ autoPromote }).where(eq(projects.id, projectId));
}

export async function requestProjectDeletion(db: Db, projectId: string): Promise<void> {
  await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, projectId));
  await wakeWorker(db);
}

export async function removeProject(db: Db, projectId: string): Promise<void> {
  await db.delete(projects).where(eq(projects.id, projectId));
}

/** Deployments that were in progress when the worker stopped. Each is tried again, up to a limit. */
export async function recoverInterrupted(db: Db, maxAttempts: number): Promise<Deployment[]> {
  const stuck = await db
    .select()
    .from(deployments)
    .where(inArray(deployments.state, ['building', 'starting']));
  for (const d of stuck) {
    if (d.attempts < maxAttempts) await transition(db, d.id, d.state, 'queued');
    else await transition(db, d.id, d.state, 'failed', { error: `The worker stopped ${d.attempts} times during this deployment` });
  }
  return stuck;
}

export type ProjectWithDeployments = Project & { deployments: Deployment[] };

async function readEverything(db: Pick<Db, 'select'>): Promise<ProjectWithDeployments[]> {
  const allProjects = await db.select().from(projects);
  const allDeployments = await db.select().from(deployments).orderBy(asc(deployments.number));
  return allProjects.map((p) => ({ ...p, deployments: allDeployments.filter((d) => d.projectId === p.id) }));
}

/** One snapshot, so a project never points at a deployment that is missing from the list. */
export const loadEverything = (db: Db): Promise<ProjectWithDeployments[]> =>
  db.transaction(readEverything, { isolationLevel: 'repeatable read', accessMode: 'read only' });

export async function appendLog(db: Db, deploymentId: string, text: string): Promise<void> {
  await db.execute(sql`
    insert into ${buildLogChunks} (deployment_id, seq, text)
    select ${deploymentId}, coalesce(max(seq) + 1, 0), ${text} from ${buildLogChunks} where deployment_id = ${deploymentId}`);
}

export async function readLog(db: Db, deploymentId: string, afterSeq = -1) {
  return db
    .select({ seq: buildLogChunks.seq, text: buildLogChunks.text })
    .from(buildLogChunks)
    .where(and(eq(buildLogChunks.deploymentId, deploymentId), gt(buildLogChunks.seq, afterSeq)))
    .orderBy(asc(buildLogChunks.seq));
}
