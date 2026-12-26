import { type PageView, slugOfHost, VISIT_RANGES, type VisitRange } from '@levi/core';
import { and, asc, count, countDistinct, desc, eq, gt, inArray, isNotNull, isNull, lt, min, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { randomBytes } from 'node:crypto';
import type { Db } from './index.ts';
import { domains, pageViews, projects, visitorKeys } from './schema.ts';

/** A page that is still open reports again before this time is over. */
const PRESENT_SECONDS = 100;
/** After this long, a page that was left open no longer counts as being looked at. */
const LONGEST_VISIT = sql`interval '12 hours'`;

export async function setAnalytics(db: Db, projectId: string, on: boolean): Promise<void> {
  await db.update(projects).set({ analytics: on }).where(eq(projects.id, projectId));
}

/** The project whose live version is at this address, if its visitors are counted. */
export async function countedProject(db: Db, host: string, appsDomain: string): Promise<string | undefined> {
  const columns = { id: projects.id, analytics: projects.analytics };
  const slug = slugOfHost(host, appsDomain);
  // The same order as in the routes: a project's own name wins over a domain.
  const [own] = slug ? await db.select(columns).from(projects).where(and(eq(projects.slug, slug), isNull(projects.deletedAt))) : [];
  const [found] = own
    ? [own]
    : await db.select(columns).from(domains).innerJoin(projects, eq(projects.id, domains.projectId)).where(and(eq(domains.host, host), isNull(projects.deletedAt)));
  return found?.analytics ? found.id : undefined;
}

/** The key that turns visitors into codes on this day. Without it, nobody can tell who a code stands for. */
export async function visitorKey(db: Db, day: string): Promise<string> {
  await db.insert(visitorKeys).values({ day, key: randomBytes(32).toString('hex') }).onConflictDoNothing();
  const [row] = await db.select().from(visitorKeys).where(eq(visitorKeys.day, day));
  return row!.key;
}

export type NewPageView = PageView & Pick<typeof pageViews.$inferInsert, 'projectId' | 'visitor' | 'country' | 'browser' | 'system' | 'device'>;

/** Notes a page view, or how long one from before has been looked at by now. */
export async function savePageView(db: Db, { seconds, ...view }: NewPageView): Promise<void> {
  await db
    .insert(pageViews)
    .values(view)
    .onConflictDoUpdate({
      target: [pageViews.projectId, pageViews.id],
      set: {
        seenAt: sql`now()`,
        // Nobody can have looked for longer than the page has been open.
        seconds: sql`greatest(${pageViews.seconds}, least(${seconds}::int, extract(epoch from now() - ${pageViews.at})::int + 2))`,
      },
      setWhere: gt(pageViews.at, sql`now() - ${LONGEST_VISIT}`),
    });
}

/** Removes what is older than the kept time, and the keys of days that are over. */
export async function removeOldVisits(db: Db, days: number): Promise<void> {
  await db.delete(pageViews).where(lt(pageViews.at, sql`now() - ${days} * interval '1 day'`));
  await db.delete(visitorKeys).where(lt(visitorKeys.day, new Date().toISOString().slice(0, 10)));
}

export const hasVisits = async (db: Db, projectId: string) =>
  (await db.select({ id: pageViews.id }).from(pageViews).where(eq(pageViews.projectId, projectId)).limit(1)).length > 0;

export interface VisitTotals {
  visitors: number;
  views: number;
  /** On average, for each visitor. Null without visitors. */
  seconds: number | null;
}
export interface VisitPoint {
  time: number;
  value: number | null;
}
export interface Counted {
  name: string;
  visitors: number;
  views: number;
}

const visitors = countDistinct(pageViews.visitor);
const totals = { visitors, views: count(), seconds: sql<number | null>`(sum(${pageViews.seconds})::float / nullif(${visitors}, 0))` };

/** Everything about the visitors of these projects, added up. */
export async function visitReport(db: Db, projectIds: string[], range: VisitRange) {
  const { seconds: length, step } = VISIT_RANGES[range];
  // In steps of five minutes, so that the points stay where they are while someone looks.
  const end = Math.ceil(Date.now() / 300_000) * 300;
  const start = end - length;
  const mine = inArray(pageViews.projectId, projectIds.length ? projectIds : ['00000000-0000-0000-0000-000000000000']);
  const within = and(mine, gt(pageViews.at, new Date(start * 1000)));
  const slot = sql<number>`floor((extract(epoch from ${pageViews.at}) - ${start}::bigint) / ${step}::int)::int`;

  const top = (column: PgColumn, limit = 10): Promise<Counted[]> =>
    db
      .select({ name: sql<string>`${column}`, visitors, views: count() })
      .from(pageViews)
      .where(and(within, isNotNull(column)))
      .groupBy(column)
      .orderBy(desc(visitors), desc(count()), asc(column))
      .limit(limit);

  const [[total], slots, [began], present, perProject, pages, sources, countries, devices, browsers, systems] = await Promise.all([
    db.select(totals).from(pageViews).where(within),
    db.select({ slot, visitors, views: count() }).from(pageViews).where(within).groupBy(sql`1`),
    db.select({ at: min(pageViews.at) }).from(pageViews).where(mine),
    db
      .select({ projectId: pageViews.projectId, visitors })
      .from(pageViews)
      .where(and(mine, gt(pageViews.at, sql`now() - ${LONGEST_VISIT}`), gt(pageViews.seenAt, sql`now() - ${PRESENT_SECONDS}::int * interval '1 second'`)))
      .groupBy(pageViews.projectId),
    db.select({ projectId: pageViews.projectId, ...totals }).from(pageViews).where(within).groupBy(pageViews.projectId),
    top(pageViews.path),
    top(pageViews.source),
    top(pageViews.country),
    top(pageViews.device),
    top(pageViews.browser),
    top(pageViews.system),
  ]);

  const bySlot = new Map(slots.map((s) => [s.slot, s]));
  const firstView = began?.at ? began.at.getTime() / 1000 : Infinity;
  const points = (figure: 'visitors' | 'views'): VisitPoint[] =>
    Array.from({ length: length / step }, (_, i) => {
      const time = start + (i + 1) * step;
      // Before the first view, nobody was counting. That is not the same as nobody visiting.
      return { time, value: time < firstView ? null : (bySlot.get(i)?.[figure] ?? 0) };
    });
  const now = new Map(present.map((p) => [p.projectId, p.visitors]));
  return {
    totals: total!,
    now: present.reduce((sum, p) => sum + p.visitors, 0),
    visitors: points('visitors'),
    views: points('views'),
    projects: new Map(perProject.map(({ projectId, ...t }) => [projectId, { ...t, now: now.get(projectId) ?? 0 }])),
    pages,
    sources,
    countries,
    devices,
    browsers,
    systems,
  };
}
export type VisitReport = Awaited<ReturnType<typeof visitReport>>;
