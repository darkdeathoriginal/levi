import { createAuth } from '@levi/auth';
import { jobHost, productionHost } from '@levi/core';
import { addJob, allowEmail, type Deployment, jobRuns, jobs, listAlerts, listJobs, type Project, removeJob, requestJob, revokeEmail, setEnvVar, users } from '@levi/db';
import { eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import type { IncomingHttpHeaders } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, deleteTestProjects, deployOk, get, newProject, pool, PREFIX, push, stack, waitFor, WORKER } from '../../worker/test/stack.ts';

const EMAIL = 'e2e-jobs@levi.invalid';
const slug = `${PREFIX}jobs`;
const live = productionHost(slug, stack.domain);
const settingsUrl = `${stack.dashboardUrl}/projects/${slug}/settings`;
const run = promisify(execFile);

let browser: Browser;
let page: Page;
let project: Project;
let deployment: Deployment;

/** What the app has seen of its jobs. */
const seen = async (path: string) => (JSON.parse((await get(live, '/jobs')).body) as { url: string; method: string; headers: IncomingHttpHeaders }[]).filter((r) => r.url === path);
const add = (path: string, id = project.id) => addJob(db, id, { path, every: 'day', time: '03:00', timeZone: 'UTC' });
const jobOf = async (id: string) => (await listJobs(db, project.id)).find((j) => j.id === id)!;
const makeDue = (id: string) => db.update(jobs).set({ nextRunAt: new Date(Date.now() - 1_000) }).where(eq(jobs.id, id));
const finished = (id: string, count = 1) =>
  waitFor('the job to finish', async () => {
    const [last, ...rest] = (await jobOf(id)).runs;
    return last?.finishedAt && rest.length === count - 1 ? last : undefined;
  });
const alertOf = async (id: string) => (await listAlerts(db)).find((a) => a.id === `job:${id}`)?.message;
const item = (path: string) => page.getByRole('region', { name: 'Jobs' }).getByRole('listitem').filter({ hasText: path }).first();

async function restartWorker(env: Record<string, string> = {}) {
  const cwd = fileURLToPath(new URL('../../..', import.meta.url));
  await run('docker', ['compose', '-f', 'infra/compose.yml', '-f', 'infra/compose.dev.yml', 'up', '-d', '--no-build', '--wait'], { cwd, env: { ...process.env, ...env } });
}

beforeAll(async () => {
  await deleteTestProjects();
  await push(slug, 'node-server');
  project = await newProject('jobs');
  await setEnvVar(db, stack.key, project.id, 'production', 'CRON_SECRET', 'let me in');
  deployment = await deployOk(project);
  await allowEmail(db, EMAIL);
  let link = '';
  const auth = createAuth({ db, masterKey: stack.key, baseUrl: stack.dashboardUrl, onSignInLink: (url) => (link = url) });
  await auth.api.signInMagicLink({ body: { email: EMAIL, callbackURL: '/' }, headers: new Headers() });
  browser = await chromium.launch({ channel: 'chrome' });
  page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Kolkata' })).newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(link);
});

afterAll(async () => {
  await browser?.close();
  await revokeEmail(db, EMAIL);
  await db.delete(users).where(eq(users.email, EMAIL));
  await deleteTestProjects();
  await pool.end();
});

it('is added in the settings, in the time zone of the person', async () => {
  await page.goto(settingsUrl);
  const section = page.getByRole('region', { name: 'Jobs' });
  const zone = section.locator('[name=timeZone]');
  await waitFor('the time zone', async () => /^Asia\/(Kolkata|Calcutta)$/.test(await zone.inputValue()));
  await section.getByLabel('Address in the app').fill('api/cleanup');
  await section.locator('[name=every]').selectOption('week');
  await section.locator('[name=day]').selectOption('Friday');
  await section.getByLabel('Time', { exact: true }).fill('21:30');
  await section.getByRole('button', { name: 'Add job' }).click();
  await section.getByText('Enter an address inside the app').waitFor();
  // Everything that was chosen is still there.
  expect(await section.getByLabel('Address in the app').inputValue()).toBe('api/cleanup');
  expect(await section.locator('[name=every]').inputValue()).toBe('week');
  expect(await section.locator('[name=day]').inputValue()).toBe('5');
  expect(await section.getByLabel('Time', { exact: true }).inputValue()).toBe('21:30');
  await section.getByLabel('Address in the app').fill('/job?from=dashboard');
  await section.getByRole('button', { name: 'Add job' }).click();
  await item('/job?from=dashboard').getByText(/^Every Friday at 21:30 \(Asia\/(Kolkata|Calcutta)\)\. Next: Fri,? \d+ \w+,? (at )?21:30$/).waitFor();
  const [job] = await listJobs(db, project.id);
  expect(job).toMatchObject({ schedule: '30 21 * * 5' });
  expect([job!.nextRunAt!.getUTCDay(), job!.nextRunAt!.getUTCHours()]).toEqual([5, 16]);

  await section.locator('[name=every]').selectOption('Cron expression');
  await section.getByLabel('Address in the app').fill('/job?from=cron');
  await section.locator('[name=cron]').fill('0 9 * * mon-fri');
  await section.getByRole('button', { name: 'Add job' }).click();
  await item('/job?from=cron').getByText('0 9 * * MON-FRI').waitFor();
});

it('runs at once if someone asks, and the app sees who is asking', async () => {
  await page.goto(settingsUrl);
  await page.getByRole('button', { name: 'Run now: /job?from=dashboard' }).click();
  await item('/job?from=dashboard').getByText('Worked').first().waitFor();
  const [request, ...more] = await seen('/job?from=dashboard');
  expect(more).toEqual([]);
  expect(request).toMatchObject({ method: 'GET', headers: { host: `${live}:${stack.port}`, 'x-forwarded-host': `${live}:${stack.port}`, 'x-forwarded-proto': 'http', authorization: 'Bearer let me in' } });
  await item('/job?from=dashboard').getByText('Last runs').click();
  await item('/job?from=dashboard').getByText('by hand').waitFor();
  // Only the worker can come in this way.
  expect((await get(jobHost(deployment.id), '/job')).status).toBe(404);
});

it('runs when its time has come, once, and then waits for the next time', async () => {
  const { id } = await add('/job?on=time');
  await makeDue(id);
  const last = await finished(id);
  expect(last).toMatchObject({ error: null, isManual: false });
  const next = (await jobOf(id)).nextRunAt!;
  expect(next.getTime()).toBeGreaterThan(Date.now());
  expect([next.getUTCHours(), next.getUTCMinutes()]).toEqual([3, 0]);
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  expect((await seen('/job?on=time')).length).toBe(1);
});

it('warns when a job fails, and says when it works again', async () => {
  const path = '/job?status=500';
  const { id } = await add(path);
  // Whoever tries it out sees the result, so nobody else has to hear about it.
  await requestJob(db, project.id, id);
  expect((await finished(id)).error).toBe('the app answered with status 500');
  await makeDue(id);
  await finished(id, 2);
  const message = `The job ${path} of ${slug} failed: the app answered with status 500`;
  expect(await waitFor('the warning', () => alertOf(id))).toBe(message);
  await page.goto(settingsUrl);
  await item(path).getByText(/It failed just now: the app answered with status 500\./).waitFor();

  await db.update(jobs).set({ path: '/job?status=204' }).where(eq(jobs.id, id));
  await requestJob(db, project.id, id);
  await waitFor('the warning to end', async () => !(await alertOf(id)));
  const { stdout, stderr } = await run('docker', ['logs', '--since', '5m', WORKER]);
  const said = (stdout + stderr).split('\n').filter((l) => l.includes(message));
  expect(said).toHaveLength(2);
  expect(said[0]).toContain(`Levi: ${message}. ${settingsUrl}#jobs`);
  expect(said[1]).toMatch(/^Levi: solved after .* It was: /);
});

it('explains other failures', async () => {
  const empty = await newProject('jobs-empty');
  const early = await add('/job', empty.id);
  await requestJob(db, empty.id, early.id);
  const errors = await Promise.all(
    ['/job?status=307', '/job?break=1', '/job?status=404'].map(async (path) => {
      const { id } = await add(path);
      await requestJob(db, project.id, id);
      return (await finished(id)).error;
    }),
  );
  expect(errors).toEqual(['the app answered with status 307', 'the app does not answer (status 502)', 'the app answered with status 404']);
  const [job] = await waitFor('the early job', async () => {
    const list = await listJobs(db, empty.id);
    return list[0]!.runs[0]?.finishedAt ? list : undefined;
  });
  expect(job!.runs[0]!.error).toBe('the project has no live version yet');
});

it('does not start a job twice at once, nor wait for a slow one', async () => {
  const slow = await add('/job?ms=9000');
  await makeDue(slow.id);
  await waitFor('the slow job', async () => (await seen('/job?ms=9000')).length === 1);
  await makeDue(slow.id);
  const quick = await add('/job?quick=1');
  await makeDue(quick.id);
  await finished(quick.id);
  await waitFor('the next time', async () => (await jobOf(slow.id)).nextRunAt! > new Date());
  expect((await jobOf(slow.id)).runs.map((r) => r.finishedAt)).toEqual([null]);
  expect(await finished(slow.id)).toMatchObject({ error: null });
  expect((await seen('/job?ms=9000')).length).toBe(1);
});

it('fits on a phone, and has no accessibility problems that can be found by a program', async () => {
  const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  for (const [colorScheme, width] of [['light', 360], ['dark', 1280]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.goto(settingsUrl);
    await page.getByRole('region', { name: 'Jobs' }).getByText('Last runs').first().waitFor();
    await page.locator('details').evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await page.evaluate(axe);
    const problems = await page.evaluate(async () => {
      const result = await (window as unknown as { axe: { run(): Promise<{ violations: { id: string }[] }> } }).axe.run();
      return result.violations.map((v) => v.id);
    });
    expect(problems, colorScheme).toEqual([]);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
});

it('ends a job that takes too long, and one that Levi did not see to its end', async () => {
  const cut = await add('/job?ms=300000');
  await makeDue(cut.id);
  await waitFor('the job to start', async () => (await seen('/job?ms=300000')).length === 1);
  await restartWorker({ LEVI_JOB_TIMEOUT_SECONDS: '3' });
  try {
    expect((await jobOf(cut.id)).runs).toMatchObject([{ error: 'Levi restarted during this run, so nobody knows how it ended' }]);
    expect(await alertOf(cut.id)).toBeUndefined();
    await makeDue(cut.id);
    expect((await finished(cut.id, 2)).error).toBe('it was not finished after 3 seconds');
    await waitFor('the warning', () => alertOf(cut.id));
  } finally {
    await restartWorker();
  }
  // A job that is gone has nothing left to warn about.
  await removeJob(db, project.id, cut.id);
  await waitFor('the warning to go', async () => !(await alertOf(cut.id)));
});

it('keeps the last 20 runs, and can be removed', async () => {
  const [job] = await listJobs(db, project.id);
  await db.insert(jobRuns).values(Array.from({ length: 25 }, () => ({ jobId: job!.id, isManual: false, startedAt: new Date(), finishedAt: new Date() })));
  await requestJob(db, project.id, job!.id);
  await waitFor('the clean-up', async () => (await jobOf(job!.id)).runs.length === 20);
  expect((await jobOf(job!.id)).runs[0]!.isManual).toBe(true);
  await page.goto(settingsUrl);
  await page.getByRole('button', { name: `Remove ${job!.path}` }).click();
  await page.getByRole('button', { name: `Remove ${job!.path}` }).waitFor({ state: 'detached' });
  expect(await db.select().from(jobRuns).where(eq(jobRuns.jobId, job!.id))).toEqual([]);
});
