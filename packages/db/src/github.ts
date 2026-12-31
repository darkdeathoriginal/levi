import { decrypt, encrypt } from '@levi/core';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { Db } from './index.ts';
import { type Deployment, type Project, wakeWorker } from './queries.ts';
import { deployments, githubApps, githubEvents, projects, pullRequests } from './schema.ts';

export interface GithubAppRecord {
  serverUrl: string;
  appId: number;
  slug: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
  webhookSecret: string;
}

const context = (serverUrl: string) => `github-app:${serverUrl}`;

export async function saveGithubApp(db: Db, key: Buffer, app: GithubAppRecord): Promise<void> {
  const { serverUrl, appId, slug, clientId, ...secrets } = app;
  const row = { appId, slug, clientId, credentials: encrypt(key, context(serverUrl), JSON.stringify(secrets)) };
  await db
    .insert(githubApps)
    .values({ serverUrl, ...row })
    .onConflictDoUpdate({ target: githubApps.serverUrl, set: row });
  await wakeWorker(db);
}

export async function loadGithubApp(db: Db, key: Buffer, serverUrl: string): Promise<GithubAppRecord | undefined> {
  const [row] = await db.select().from(githubApps).where(eq(githubApps.serverUrl, serverUrl));
  if (!row) return undefined;
  const { appId, slug, clientId } = row;
  const secrets = JSON.parse(decrypt(key, context(serverUrl), row.credentials)) as Pick<
    GithubAppRecord,
    'clientSecret' | 'privateKey' | 'webhookSecret'
  >;
  return { serverUrl, appId, slug, clientId, ...secrets };
}

/** Whether new pull requests get a comment with the address of their preview. */
export async function hasPullComments(db: Db, serverUrl: string): Promise<boolean> {
  const [row] = await db.select({ on: githubApps.pullComments }).from(githubApps).where(eq(githubApps.serverUrl, serverUrl));
  return row?.on ?? false;
}

export async function setPullComments(db: Db, serverUrl: string, pullComments: boolean): Promise<void> {
  await db.update(githubApps).set({ pullComments }).where(eq(githubApps.serverUrl, serverUrl));
  await wakeWorker(db);
}

/** Forgets the app. Projects keep working, but pushes no longer deploy by themselves. */
export async function removeGithubApp(db: Db, serverUrl: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(githubApps).where(eq(githubApps.serverUrl, serverUrl));
    await tx.delete(githubEvents).where(eq(githubEvents.serverUrl, serverUrl));
    const linked = await tx.select().from(projects).where(isNotNull(projects.githubRepoId));
    const here = linked.filter((p) => p.repoUrl.startsWith(`${serverUrl}/`)).map((p) => p.id);
    if (here.length) await tx.update(projects).set(UNLINKED).where(inArray(projects.id, here));
  });
}

const UNLINKED = { githubRepoId: null, githubInstallationId: null, githubLinkedAt: null };

export async function linkProject(db: Db, projectId: string, link: { repoId: number; installationId: number } | null): Promise<void> {
  await db
    .update(projects)
    .set(
      link
        ? {
            githubRepoId: link.repoId,
            githubInstallationId: link.installationId,
            githubLinkedAt: sql`coalesce(${projects.githubLinkedAt}, now())`,
          }
        : UNLINKED,
    )
    .where(eq(projects.id, projectId));
}

export const activeProjects = (db: Db): Promise<Project[]> => db.select().from(projects).where(isNull(projects.deletedAt));

export type GithubEvent = typeof githubEvents.$inferSelect;
export type EventSubject = Pick<GithubEvent, 'kind' | 'repoId' | 'subject'>;

/** Notes that something changed. Returns false if this delivery is already known. */
export async function recordEvent(db: Db, serverUrl: string, id: string, event: EventSubject): Promise<boolean> {
  const rows = await db
    .insert(githubEvents)
    .values({ id, serverUrl, ...event, handledAt: event.kind === 'other' ? new Date() : null })
    .onConflictDoNothing()
    .returning({ id: githubEvents.id });
  if (rows.length) await wakeWorker(db);
  return rows.length === 1;
}

export async function unknownEvents(db: Db, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const known = await db.select({ id: githubEvents.id }).from(githubEvents).where(inArray(githubEvents.id, ids));
  const seen = new Set(known.map((k) => k.id));
  return ids.filter((id) => !seen.has(id));
}

export const openEvents = (db: Db, serverUrl: string): Promise<GithubEvent[]> =>
  db
    .select()
    .from(githubEvents)
    .where(and(eq(githubEvents.serverUrl, serverUrl), isNull(githubEvents.handledAt), lte(githubEvents.nextTryAt, new Date())))
    .orderBy(asc(githubEvents.receivedAt))
    .limit(50);

const MAX_ATTEMPTS = 10;

export async function finishEvent(db: Db, event: GithubEvent, error?: string): Promise<void> {
  const attempts = event.attempts + 1;
  const done = error === undefined || attempts >= MAX_ATTEMPTS;
  await db
    .update(githubEvents)
    .set({
      attempts,
      error: error ?? null,
      handledAt: done ? new Date() : null,
      nextTryAt: new Date(Date.now() + Math.min(5_000 * 2 ** attempts, 600_000)),
    })
    .where(eq(githubEvents.id, event.id));
}

export async function pruneEvents(db: Db, olderThan: Date): Promise<void> {
  await db.delete(githubEvents).where(and(isNotNull(githubEvents.handledAt), lt(githubEvents.receivedAt, olderThan)));
}

export type PullRequest = typeof pullRequests.$inferSelect;
export type PullRequestInfo = Omit<PullRequest, 'commentId' | 'commentBody'>;

export async function savePull(db: Db, pull: PullRequestInfo): Promise<void> {
  await db
    .insert(pullRequests)
    .values(pull)
    .onConflictDoUpdate({ target: [pullRequests.projectId, pullRequests.number], set: pull });
}

export async function hasOtherOpenPull(db: Db, pull: PullRequestInfo): Promise<boolean> {
  const rows = await db
    .select({ number: pullRequests.number })
    .from(pullRequests)
    .where(
      and(
        eq(pullRequests.projectId, pull.projectId),
        eq(pullRequests.branch, pull.branch),
        eq(pullRequests.isOpen, true),
        ne(pullRequests.number, pull.number),
      ),
    )
    .limit(1);
  return rows.length === 1;
}

export async function openPulls(db: Db, projectIds: string[]): Promise<PullRequest[]> {
  if (!projectIds.length) return [];
  return db
    .select()
    .from(pullRequests)
    .where(and(inArray(pullRequests.projectId, projectIds), eq(pullRequests.isOpen, true)))
    .orderBy(desc(pullRequests.number));
}

/** Pull requests whose comment may need a change, each with the newest deployment of its branch. Without `create`, only those that have a comment. */
export async function pullsToComment(db: Db, create: boolean) {
  const rows = await db
    .select({ project: projects, pull: pullRequests })
    .from(pullRequests)
    .innerJoin(projects, eq(projects.id, pullRequests.projectId))
    .where(
      and(
        isNull(projects.deletedAt),
        isNotNull(projects.githubRepoId),
        // A closed one needs at most a last change to a comment that exists.
        or(create ? eq(pullRequests.isOpen, true) : undefined, isNotNull(pullRequests.commentId)),
      ),
    );
  if (!rows.length) return [];
  const newest = await db
    .selectDistinctOn([deployments.projectId, deployments.branch])
    .from(deployments)
    .where(inArray(deployments.projectId, [...new Set(rows.map((r) => r.project.id))]))
    .orderBy(deployments.projectId, deployments.branch, desc(deployments.number));
  return rows.map((row) => ({
    ...row,
    deployment: newest.find((d) => d.projectId === row.project.id && d.branch === row.pull.branch),
  }));
}

export async function saveComment(db: Db, pull: PullRequest, commentId: number | null, commentBody: string | null): Promise<void> {
  await db
    .update(pullRequests)
    .set({ commentId, commentBody })
    .where(and(eq(pullRequests.projectId, pull.projectId), eq(pullRequests.number, pull.number)));
}

/** What GitHub should show for a deployment, in GitHub's words. */
const wantedState = sql<string>`case
  when ${deployments.state} = 'ready' and ${deployments.retiredAt} is not null then 'inactive'
  when ${deployments.state} = 'ready' then 'success'
  when ${deployments.state} = 'failed' then 'failure'
  when ${deployments.state} = 'canceled' then 'inactive'
  when ${deployments.state} = 'queued' then 'queued'
  else 'in_progress' end`;

/** Deployments whose state GitHub does not know yet. Those from before the connection are left out. */
export function deploymentsToReport(db: Db): Promise<{ project: Project; deployment: Deployment; state: string }[]> {
  return db
    .select({ project: projects, deployment: deployments, state: wantedState })
    .from(deployments)
    .innerJoin(projects, eq(projects.id, deployments.projectId))
    .where(
      and(
        isNull(projects.deletedAt),
        isNotNull(projects.githubRepoId),
        isNotNull(deployments.commitSha),
        gte(deployments.createdAt, projects.githubLinkedAt),
        ne(deployments.state, 'waiting'),
        sql`${deployments.githubState} is distinct from ${wantedState}`,
      ),
    )
    .orderBy(asc(deployments.number))
    .limit(50);
}

export async function saveReport(db: Db, id: string, report: { githubDeploymentId?: number; githubState?: string }): Promise<void> {
  await db.update(deployments).set(report).where(eq(deployments.id, id));
}
