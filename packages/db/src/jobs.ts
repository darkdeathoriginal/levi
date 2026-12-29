import { InputError, MAX_JOBS, nextRun, parseJobPath, parseSchedule, parseTimeZone, type ScheduleChoice } from '@levi/core';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, notInArray, or, sql } from 'drizzle-orm';
import type { Db } from './index.ts';
import { type Project, wakeWorker } from './queries.ts';
import { jobRuns, jobs, projects, serverAlerts } from './schema.ts';

export type Job = typeof jobs.$inferSelect;
export type JobRun = typeof jobRuns.$inferSelect;

const KEPT_RUNS = 20;
export const JOB_ALERT = 'job:';

export async function addJob(db: Db, projectId: string, entered: ScheduleChoice & { path: string; timeZone: string }): Promise<Job> {
  const path = parseJobPath(entered.path);
  const schedule = parseSchedule(entered);
  const timeZone = parseTimeZone(entered.timeZone);
  const [{ count } = { count: 0 }] = await db.select({ count: sql<number>`count(*)::int` }).from(jobs).where(eq(jobs.projectId, projectId));
  if (count >= MAX_JOBS) throw new InputError(`A project can have ${MAX_JOBS} jobs`);
  const [job] = await db.insert(jobs).values({ projectId, path, schedule, timeZone, nextRunAt: nextRun(schedule, timeZone, new Date()) }).returning();
  return job!;
}

export async function removeJob(db: Db, projectId: string, id: string): Promise<void> {
  await db.delete(jobs).where(and(eq(jobs.projectId, projectId), eq(jobs.id, id)));
}

/** Runs a job once, apart from its schedule. */
export async function requestJob(db: Db, projectId: string, id: string): Promise<void> {
  await db.update(jobs).set({ requestedAt: new Date() }).where(and(eq(jobs.projectId, projectId), eq(jobs.id, id)));
  await wakeWorker(db);
}

/** The jobs of a project with their last runs, newest first. */
export async function listJobs(db: Db, projectId: string): Promise<(Job & { runs: JobRun[] })[]> {
  const list = await db.select().from(jobs).where(eq(jobs.projectId, projectId)).orderBy(asc(jobs.createdAt), asc(jobs.id));
  if (!list.length) return [];
  const runs = await db.select().from(jobRuns).where(inArray(jobRuns.jobId, list.map((j) => j.id))).orderBy(desc(jobRuns.id));
  return list.map((job) => ({ ...job, runs: runs.filter((r) => r.jobId === job.id) }));
}

export interface DueJob {
  job: Job;
  project: Project;
  run: JobRun;
}

/**
 * Takes the jobs whose time has come, and sets their next time. A job that missed several times, because Levi was
 * stopped, runs once. One that is still `running` leaves this time out.
 */
export async function claimJobs(db: Db, running: ReadonlySet<string>, now = new Date()): Promise<DueJob[]> {
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ job: jobs, project: projects })
      .from(jobs)
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(and(isNull(projects.deletedAt), or(lte(jobs.nextRunAt, now), isNotNull(jobs.requestedAt))))
      .for('update', { of: jobs, skipLocked: true });
    const claimed: DueJob[] = [];
    for (const { job, project } of due) {
      const isTime = job.nextRunAt !== null && job.nextRunAt <= now;
      const nextRunAt = isTime ? (nextRun(job.schedule, job.timeZone, now) ?? null) : job.nextRunAt;
      await tx.update(jobs).set({ nextRunAt, requestedAt: null }).where(eq(jobs.id, job.id));
      if (running.has(job.id)) continue;
      const [run] = await tx.insert(jobRuns).values({ jobId: job.id, isManual: !isTime, startedAt: now }).returning();
      claimed.push({ job, project, run: run! });
    }
    return claimed;
  });
}

/** Without an error, the job has done its work. */
export async function finishRun(db: Db, run: JobRun, error: string | null): Promise<void> {
  await db.update(jobRuns).set({ finishedAt: new Date(), error }).where(eq(jobRuns.id, run.id));
  const kept = db.select({ id: jobRuns.id }).from(jobRuns).where(eq(jobRuns.jobId, run.jobId)).orderBy(desc(jobRuns.id)).limit(KEPT_RUNS);
  await db.delete(jobRuns).where(and(eq(jobRuns.jobId, run.jobId), notInArray(jobRuns.id, kept)));
}

/** Runs from before this worker started. The app may have gone on with them, but nobody was there for the answer. */
export async function closeInterruptedRuns(db: Db): Promise<void> {
  await db.update(jobRuns).set({ finishedAt: new Date(), error: 'Levi restarted during this run, so nobody knows how it ended' }).where(isNull(jobRuns.finishedAt));
}

/** Warnings about jobs that were removed. They are not solved, only gone, so nobody hears about it. */
export async function forgetJobAlerts(db: Db): Promise<void> {
  await db.delete(serverAlerts).where(
    sql`${serverAlerts.id} like ${`${JOB_ALERT}%`} and not exists (select 1 from ${jobs} where ${serverAlerts.id} = ${JOB_ALERT} || ${jobs.id}::text)`,
  );
}
