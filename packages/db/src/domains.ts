import { InputError, liveHost, parseDomain, productionHost, slugOfHost } from '@levi/core';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from './index.ts';
import { type Project, wakeWorker } from './queries.ts';
import { domains, projects } from './schema.ts';

export type Domain = typeof domains.$inferSelect;

export interface Addresses {
  /** Apps are served at names under this domain. */
  appsDomain: string;
  dashboardUrl: string;
}

/** Oldest first: the first one that works is the project's main address. */
export async function listDomains(db: Pick<Db, 'select'>, projectIds: string[]): Promise<Domain[]> {
  if (!projectIds.length) return [];
  return db.select().from(domains).where(inArray(domains.projectId, projectIds)).orderBy(asc(domains.createdAt), asc(domains.host));
}

/** The address to show for the live version of a project. */
export const findLiveHost = async (db: Db, project: Pick<Project, 'id' | 'slug'>, appsDomain: string) =>
  liveHost(project.slug, appsDomain, await listDomains(db, [project.id]));

const taken = (host: string, slug: string) => new InputError(`${host} already belongs to the project "${slug}"`);

async function ownerOf(db: Db, host: string): Promise<string | undefined> {
  const [owner] = await db
    .select({ slug: projects.slug })
    .from(domains)
    .innerJoin(projects, eq(projects.id, domains.projectId))
    .where(eq(domains.host, host));
  return owner?.slug;
}

export async function assertNameIsFree(db: Db, slug: string, appsDomain: string): Promise<void> {
  const host = productionHost(slug, appsDomain);
  const owner = await ownerOf(db, host);
  if (owner) throw taken(host, owner);
}

export async function addDomain(db: Db, projectId: string, value: string, { appsDomain, dashboardUrl }: Addresses): Promise<string> {
  const host = parseDomain(value);
  if (host === new URL(dashboardUrl).hostname) throw new InputError(`${host} belongs to the dashboard`);
  const slug = slugOfHost(host, appsDomain);
  if (slug) {
    if (slug.includes('-git-')) throw new InputError(`Names with "-git-" under ${appsDomain} belong to previews`);
    const [project] = await db.select({ slug: projects.slug }).from(projects).where(eq(projects.slug, slug));
    if (project) throw taken(host, project.slug);
  }
  const added = await db.insert(domains).values({ host, projectId }).onConflictDoNothing().returning();
  if (!added.length) throw taken(host, (await ownerOf(db, host)) ?? 'another project');
  await wakeWorker(db);
  return host;
}

export async function removeDomain(db: Db, projectId: string, host: string): Promise<void> {
  await db.delete(domains).where(and(eq(domains.projectId, projectId), eq(domains.host, host)));
  await wakeWorker(db);
}

/** Every domain of a project that is not being deleted. */
export async function activeDomains(db: Db): Promise<Domain[]> {
  const rows = await db.select({ domain: domains }).from(domains).innerJoin(projects, eq(projects.id, domains.projectId)).where(isNull(projects.deletedAt));
  return rows.map((r) => r.domain);
}

export async function saveDomainCheck(db: Db, { host, projectId }: Domain, check: Pick<Domain, 'connectedAt' | 'problem'>): Promise<void> {
  // It may have been given to another project since the check started.
  await db.update(domains).set(check).where(and(eq(domains.host, host), eq(domains.projectId, projectId)));
}
