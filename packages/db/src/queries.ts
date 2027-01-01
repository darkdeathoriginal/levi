import {
  assertBranch,
  assertEnvName,
  assertForkBranch,
  assertProjectSlug,
  assertRepoUrl,
  canTransition,
  decrypt,
  type DeploymentState,
  encrypt,
  type EnvVars,
  InputError,
  isFinished,
  newDeploymentId,
  normalizeRootDir,
  parseFolders,
  type PauseChoice,
  pausesAutoPromote,
  protectPassword,
  type RepoUrlOptions,
  shouldAutoPromote,
} from '@levi/core';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, max, sql } from 'drizzle-orm';
import { assertNameIsFree, type Domain } from './domains.ts';
import type { Db } from './index.ts';
import { allowedEmails, buildLogChunks, deployments, domains, envVars, projects, serverAlerts, sessions, users } from './schema.ts';

export type Project = typeof projects.$inferSelect;
export type Deployment = typeof deployments.$inferSelect;
export type EnvTarget = 'production' | 'preview';

/** The worker listens on this channel, so it reacts at once instead of at its next poll. */
export const WAKE_CHANNEL = 'levi_wake';
export const wakeWorker = (db: Pick<Db, 'execute'>) => db.execute(sql`select pg_notify(${WAKE_CHANNEL}, '')`);

const envContext = (projectId: string, target: EnvTarget, name: string) => `env:${projectId}:${target}:${name}`;
const snapshotContext = (deploymentId: string) => `snapshot:${deploymentId}`;

type OptionalSettings =
  | 'productionBranch'
  | 'rootDir'
  | 'installCommand'
  | 'buildCommand'
  | 'outputDir'
  | 'startCommand'
  | 'storage'
  | 'nodeVersion'
  | 'healthPath'
  | 'memoryMb';
export type NewProject = Pick<Project, 'slug' | 'repoUrl'> & Partial<Pick<Project, OptionalSettings>>;

export async function createProject(
  db: Db,
  input: NewProject,
  options: RepoUrlOptions & { /** Checks that no project has this name's address as a domain. */ appsDomain?: string } = {},
): Promise<Project> {
  assertProjectSlug(input.slug);
  if (options.appsDomain) await assertNameIsFree(db, input.slug, options.appsDomain);
  assertRepoUrl(input.repoUrl, options);
  if (input.productionBranch !== undefined) assertBranch(input.productionBranch);
  if (input.healthPath !== undefined && !input.healthPath.startsWith('/')) {
    throw new InputError('The health path must start with /');
  }
  const [project] = await db
    .insert(projects)
    .values({
      ...input,
      rootDir: normalizeRootDir(input.rootDir ?? ''),
      storage: parseFolders(input.storage ?? []),
      outputDir: normalizeRootDir(input.outputDir ?? '') || null,
    })
    .onConflictDoNothing({ target: projects.slug })
    .returning();
  if (!project) throw new InputError(`There is already a project named "${input.slug}"`);
  return project;
}

export type ProjectSettingsInput = Pick<Project, Exclude<OptionalSettings, 'memoryMb'>>;

export async function updateProject(db: Db, projectId: string, input: ProjectSettingsInput): Promise<void> {
  assertBranch(input.productionBranch);
  if (!input.healthPath.startsWith('/')) throw new InputError('The health path must start with /');
  await db
    .update(projects)
    .set({
      ...input,
      rootDir: normalizeRootDir(input.rootDir),
      storage: parseFolders(input.storage),
      outputDir: normalizeRootDir(input.outputDir ?? '') || null,
    })
    .where(eq(projects.id, projectId));
}

export interface ProjectSummary {
  project: Project;
  latest: Deployment | undefined;
}

/** Every project with its newest deployment, most recently active first. */
export async function listProjects(db: Db): Promise<ProjectSummary[]> {
  const all = await db.select().from(projects).where(isNull(projects.deletedAt));
  const newest = await db
    .selectDistinctOn([deployments.projectId])
    .from(deployments)
    .orderBy(deployments.projectId, desc(deployments.number));
  const activity = (s: ProjectSummary) => (s.latest?.createdAt ?? s.project.createdAt).getTime();
  return all
    .map((project) => ({ project, latest: newest.find((d) => d.projectId === project.id) }))
    .sort((a, b) => activity(b) - activity(a));
}

export async function listDeployments(db: Db, projectId: string, limit: number): Promise<Deployment[]> {
  return db
    .select()
    .from(deployments)
    .where(eq(deployments.projectId, projectId))
    .orderBy(desc(deployments.number))
    .limit(limit);
}

export interface DeploymentFilter {
  projectId?: string;
  branch?: string;
  states?: readonly DeploymentState[];
  target?: EnvTarget;
  /** Only deployments older than the one with this number. */
  before?: number;
}

/** Deployments with their project, newest first. */
export async function searchDeployments(db: Db, filter: DeploymentFilter, limit: number) {
  return db
    .select({ deployment: deployments, project: projects })
    .from(deployments)
    .innerJoin(projects, eq(projects.id, deployments.projectId))
    .where(
      and(
        isNull(projects.deletedAt),
        filter.projectId ? eq(deployments.projectId, filter.projectId) : undefined,
        filter.branch ? eq(deployments.branch, filter.branch) : undefined,
        filter.states ? inArray(deployments.state, [...filter.states]) : undefined,
        filter.target ? eq(deployments.target, filter.target) : undefined,
        filter.before ? lt(deployments.number, filter.before) : undefined,
      ),
    )
    .orderBy(desc(deployments.number))
    .limit(limit);
}

/** Branches that were ever deployed, the most recently used first. */
export async function listBranches(db: Db, projectId: string): Promise<string[]> {
  const rows = await db
    .select({ branch: deployments.branch })
    .from(deployments)
    .where(eq(deployments.projectId, projectId))
    .groupBy(deployments.branch)
    .orderBy(desc(max(deployments.number)))
    .limit(100);
  return rows.map((r) => r.branch);
}

/** The version before the live one that can go live again without a build. */
export async function rollbackTarget(db: Db, live: Deployment): Promise<Deployment | undefined> {
  const [target] = await db
    .select()
    .from(deployments)
    .where(
      and(
        eq(deployments.projectId, live.projectId),
        eq(deployments.state, 'ready'),
        eq(deployments.target, 'production'),
        isNotNull(deployments.image),
        lt(deployments.number, live.number),
      ),
    )
    .orderBy(desc(deployments.number))
    .limit(1);
  return target;
}

export async function findProjectById(db: Db, id: string): Promise<Project | undefined> {
  const [project] = await db.select().from(projects).where(and(eq(projects.id, id), isNull(projects.deletedAt)));
  return project;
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

/** Names only: a stored value is never shown again. */
export async function listEnvVars(db: Db, projectId: string) {
  return db
    .select({ target: envVars.target, name: envVars.name, updatedAt: envVars.updatedAt })
    .from(envVars)
    .where(eq(envVars.projectId, projectId))
    .orderBy(asc(envVars.name));
}

export async function deleteEnvVar(db: Db, projectId: string, target: EnvTarget, name: string): Promise<void> {
  await db
    .delete(envVars)
    .where(and(eq(envVars.projectId, projectId), eq(envVars.target, target), eq(envVars.name, name)));
}

export interface NewDeployment {
  branch?: string;
  commitSha?: string;
  commitMessage?: string;
  /** Number of the pull request when the code comes from a fork. It then waits for approval. */
  forkPull?: number;
}

type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0];

/** The row lock keeps a project's deployments in order, and its decisions about them one at a time. */
async function lockProject(tx: Transaction, projectId: string): Promise<Project | undefined> {
  const [project] = await tx
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
    .for('update');
  return project;
}

async function insertDeployment(tx: Transaction, key: Buffer, project: Project, input: NewDeployment): Promise<Deployment> {
  if (input.commitSha && !/^[0-9a-f]{40}$/.test(input.commitSha)) {
    throw new InputError('A commit must be a full 40-character SHA');
  }
  const fork = input.forkPull !== undefined;
  const branch = input.branch ?? project.productionBranch;
  if (fork) assertForkBranch(branch);
  else assertBranch(branch);
  const target: EnvTarget = !fork && branch === project.productionBranch ? 'production' : 'preview';

  const env: EnvVars = {};
  const rows = await tx
    .select()
    .from(envVars)
    .where(and(eq(envVars.projectId, project.id), eq(envVars.target, target)));
  for (const row of rows) env[row.name] = decrypt(key, envContext(project.id, target, row.name), row.value);

  await tx
    .update(deployments)
    .set({ state: 'canceled', error: 'A newer deployment replaced this one', finishedAt: new Date() })
    .where(
      and(
        eq(deployments.projectId, project.id),
        eq(deployments.branch, branch),
        inArray(deployments.state, ['waiting', 'queued']),
      ),
    );

  const id = newDeploymentId();
  const [deployment] = await tx
    .insert(deployments)
    .values({
      id,
      projectId: project.id,
      branch,
      target,
      state: fork ? 'waiting' : 'queued',
      forkPull: input.forkPull,
      commitSha: input.commitSha,
      commitMessage: input.commitMessage,
      envSnapshot: encrypt(key, snapshotContext(id), JSON.stringify(env)),
    })
    .returning();
  await wakeWorker(tx);
  return deployment!;
}

/** Queues a deployment. Older ones still waiting on the same branch are canceled: only the newest matters. */
export async function createDeployment(
  db: Db,
  key: Buffer,
  project: Pick<Project, 'id'>,
  input: NewDeployment = {},
): Promise<Deployment> {
  return db.transaction(async (tx) => {
    const current = await lockProject(tx, project.id);
    if (!current) throw new InputError('The project no longer exists');
    return insertDeployment(tx, key, current, input);
  });
}

/**
 * Makes sure the newest deployment of a branch is this commit. Does nothing if it already is, so it can
 * be called for the same push more than once. A closed branch that comes back is built again.
 */
export async function deployCommit(
  db: Db,
  key: Buffer,
  projectId: string,
  input: NewDeployment & { branch: string; commitSha: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    const project = await lockProject(tx, projectId);
    if (!project) return;
    const [newest] = await tx
      .select()
      .from(deployments)
      .where(and(eq(deployments.projectId, projectId), eq(deployments.branch, input.branch)))
      .orderBy(desc(deployments.number))
      .limit(1);
    if (newest?.commitSha === input.commitSha && !newest.retiredAt) return;
    await insertDeployment(tx, key, project, input);
  });
}

/** The branch or pull request is closed: its previews stop, and what is still in progress is canceled. */
export async function retireBranch(db: Db, projectId: string, branch: string): Promise<void> {
  await db.transaction(async (tx) => {
    const project = await lockProject(tx, projectId);
    if (!project || branch === project.productionBranch) return;
    const mine = and(eq(deployments.projectId, projectId), eq(deployments.branch, branch), isNull(deployments.retiredAt));
    const error = 'The branch or pull request was closed';
    await tx
      .update(deployments)
      .set({ state: 'canceled', error, finishedAt: new Date() })
      .where(and(mine, inArray(deployments.state, ['waiting', 'queued'])));
    await tx
      .update(deployments)
      .set({ cancelRequestedAt: new Date() })
      .where(and(mine, inArray(deployments.state, ['building', 'starting'])));
    await tx.update(deployments).set({ retiredAt: new Date() }).where(mine);
    await wakeWorker(tx);
  });
}

/** Lets a fork's commit be built. The approval counts for this one commit only. */
export async function approveDeployment(db: Db, projectId: string, id: string): Promise<void> {
  const deployment = await findDeployment(db, id);
  if (deployment?.projectId !== projectId) throw new InputError('This project has no such deployment');
  if (!(await transition(db, id, 'waiting', 'queued'))) throw new InputError('This deployment is no longer waiting');
  await wakeWorker(db);
}

export const readEnvSnapshot = (key: Buffer, deployment: Pick<Deployment, 'id' | 'envSnapshot'>) =>
  JSON.parse(decrypt(key, snapshotContext(deployment.id), deployment.envSnapshot)) as EnvVars;

export async function findDeployment(db: Db, id: string): Promise<Deployment | undefined> {
  const [deployment] = await db.select().from(deployments).where(eq(deployments.id, id));
  return deployment;
}

/** Which project each deployment belongs to. */
export async function deploymentOwners(db: Db, ids: string[]) {
  if (!ids.length) return [];
  return db
    .select({ id: deployments.id, project: deployments.projectId, target: deployments.target })
    .from(deployments)
    .where(inArray(deployments.id, ids));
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

/** Stops a deployment that is not finished: at once while it waits, otherwise through the worker. */
export async function cancelDeployment(db: Db, projectId: string, id: string): Promise<void> {
  const mine = and(eq(deployments.id, id), eq(deployments.projectId, projectId));
  const waiting = await db
    .update(deployments)
    .set({ state: 'canceled', error: CANCELED, finishedAt: new Date() })
    .where(and(mine, inArray(deployments.state, ['waiting', 'queued'])))
    .returning({ id: deployments.id });
  if (waiting.length) return;
  await db
    .update(deployments)
    .set({ cancelRequestedAt: new Date() })
    .where(and(mine, inArray(deployments.state, ['building', 'starting'])));
  await wakeWorker(db);
}

export const CANCELED = 'Canceled';

export async function canceledInProgress(db: Db): Promise<string[]> {
  const rows = await db
    .select({ id: deployments.id })
    .from(deployments)
    .where(and(isNotNull(deployments.cancelRequestedAt), inArray(deployments.state, ['building', 'starting'])));
  return rows.map((r) => r.id);
}

type DeploymentChanges = Partial<Pick<Deployment, 'commitSha' | 'commitMessage' | 'image' | 'kind' | 'error' | 'pausedAt'>>;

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

/** Whether a deployment goes live by itself once it is ready. */
export function goesLive(project: Project, deployment: Deployment, current: Deployment | undefined): boolean {
  // Production without an image cannot run, so this replaces it even while automatic promotion is off.
  const replacesLost = current?.image === null && deployment.target === 'production' && deployment.number > current.number;
  return replacesLost || shouldAutoPromote(project, deployment, current);
}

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
    const promoted = goesLive(project, deployment, await currentProduction(tx, project));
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
  if (target?.projectId !== projectId) throw new InputError('This project has no such deployment');
  if (target.state !== 'ready') throw new InputError(`Only a ready deployment can go live; this one is ${target.state}`);
  if (target.target !== 'production') {
    throw new InputError('This was built with the preview variables. Deploy its code from the production branch instead');
  }
  if (!target.image) throw new InputError('The image of this deployment was cleaned up. Redeploy its commit instead');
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

/** Locks the previews of a project, or opens them again. Whoever entered an older password has to enter the new one. */
export async function setPreviewPassword(db: Db, projectId: string, password: string | null): Promise<void> {
  const previewPassword = password === null ? null : await protectPassword(password);
  await db.update(projects).set({ previewPassword }).where(eq(projects.id, projectId));
  await wakeWorker(db);
}

export async function setPause(db: Db, projectId: string, pause: PauseChoice): Promise<void> {
  await db.update(projects).set({ pause }).where(eq(projects.id, projectId));
  await wakeWorker(db);
}

export async function requestProjectDeletion(db: Db, projectId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, projectId));
    // At once, so that another project can take them over.
    await tx.delete(domains).where(eq(domains.projectId, projectId));
    await wakeWorker(tx);
  });
}

export async function removeProject(db: Db, projectId: string): Promise<void> {
  await db.delete(projects).where(eq(projects.id, projectId));
}

/** Deployments that were in progress when the worker stopped. Each is tried again, up to a limit. Returns the ones it gave up. */
export async function recoverInterrupted(db: Db, maxAttempts: number): Promise<{ stuck: Deployment[]; failed: (Deployment & { error: string })[] }> {
  const stuck = await db
    .select()
    .from(deployments)
    .where(inArray(deployments.state, ['building', 'starting']));
  const failed: (Deployment & { error: string })[] = [];
  for (const d of stuck) {
    const error = `The worker stopped ${d.attempts} times during this deployment`;
    if (d.cancelRequestedAt) await transition(db, d.id, d.state, 'canceled', { error: CANCELED });
    else if (d.attempts < maxAttempts) await transition(db, d.id, d.state, 'queued');
    else if (await transition(db, d.id, d.state, 'failed', { error })) failed.push({ ...d, error });
  }
  return { stuck, failed };
}

export type ProjectWithDeployments = Project & { deployments: Deployment[]; domains: Domain[] };

async function readEverything(db: Pick<Db, 'select'>): Promise<ProjectWithDeployments[]> {
  const allProjects = await db.select().from(projects);
  const allDeployments = await db.select().from(deployments).orderBy(asc(deployments.number));
  const allDomains = await db.select().from(domains).orderBy(asc(domains.createdAt), asc(domains.host));
  return allProjects.map((p) => ({
    ...p,
    deployments: allDeployments.filter((d) => d.projectId === p.id),
    domains: allDomains.filter((d) => d.projectId === p.id),
  }));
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

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export async function isEmailAllowed(db: Db, email: string): Promise<boolean> {
  const rows = await db.select().from(allowedEmails).where(eq(allowedEmails.email, normalizeEmail(email)));
  return rows.length === 1;
}

export async function allowEmail(db: Db, email: string): Promise<string> {
  const normalized = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+$/.test(normalized)) throw new InputError(`Not an email address: ${JSON.stringify(email)}`);
  await db.insert(allowedEmails).values({ email: normalized }).onConflictDoNothing();
  return normalized;
}

/** Takes access away at once: existing sessions end too. */
export async function revokeEmail(db: Db, email: string): Promise<boolean> {
  const normalized = normalizeEmail(email);
  return db.transaction(async (tx) => {
    const removed = await tx.delete(allowedEmails).where(eq(allowedEmails.email, normalized)).returning();
    const people = tx.select({ id: users.id }).from(users).where(eq(users.email, normalized));
    await tx.delete(sessions).where(inArray(sessions.userId, people));
    return removed.length === 1;
  });
}

export async function listAllowedEmails(db: Db): Promise<string[]> {
  return (await db.select().from(allowedEmails).orderBy(asc(allowedEmails.email))).map((r) => r.email);
}

export interface ServerAlert {
  id: string;
  message: string;
  /** Where to look. It is sent, but not stored. */
  link?: string;
}

export type SolvedAlert = ServerAlert & { since: Date };

/**
 * Stores the current problems. Returns what is new and what is solved, so each is announced once.
 * `mine` picks the kind of problems that the caller knows about. Others stay as they are.
 */
export async function updateAlerts(
  db: Db,
  current: ServerAlert[],
  mine: (id: string) => boolean,
): Promise<{ added: ServerAlert[]; solved: SolvedAlert[] }> {
  return db.transaction(async (tx) => {
    const known = (await tx.select().from(serverAlerts)).filter((k) => mine(k.id));
    const solved = known.filter((k) => !current.some((c) => c.id === k.id));
    const added = current.filter((c) => !known.some((k) => k.id === c.id));
    if (solved.length) await tx.delete(serverAlerts).where(inArray(serverAlerts.id, solved.map((s) => s.id)));
    for (const { id, message } of current) {
      await tx.insert(serverAlerts).values({ id, message }).onConflictDoUpdate({ target: serverAlerts.id, set: { message } });
    }
    return { added, solved };
  });
}

/** Whether the last finished production deployment before this one failed. */
export async function failedBefore(db: Db, deployment: Pick<Deployment, 'projectId' | 'number'>): Promise<boolean> {
  const [last] = await db
    .select({ state: deployments.state })
    .from(deployments)
    .where(
      and(
        eq(deployments.projectId, deployment.projectId),
        eq(deployments.target, 'production'),
        lt(deployments.number, deployment.number),
        inArray(deployments.state, ['ready', 'failed']),
      ),
    )
    .orderBy(desc(deployments.number))
    .limit(1);
  return last?.state === 'failed';
}

export const listAlerts = (db: Db) => db.select().from(serverAlerts).orderBy(asc(serverAlerts.since));
