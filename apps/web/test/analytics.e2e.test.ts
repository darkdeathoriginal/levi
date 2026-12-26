import { createAuth } from '@levi/auth';
import { branchHost, productionHost } from '@levi/core';
import { allowEmail, pageViews, type Project, removeOldVisits, revokeEmail, setAnalytics, users, visitorKeys, visitReport } from '@levi/db';
import { asc, eq, sql } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, deleteTestProjects, deployOk, docker, get, newProject, pool, PREFIX, push, stack, waitFor, WORKER } from '../../worker/test/stack.ts';

const EMAIL = 'e2e-analytics@levi.invalid';
const slug = `${PREFIX}visits`;
const host = productionHost(slug, stack.domain);
const appUrl = `http://${host}:${stack.port}`;
const pageUrl = `${stack.dashboardUrl}/projects/${slug}/analytics`;
const PHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const LAPTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

let browser: Browser;
let page: Page;
let project: Project;

const tile = (name: string) => page.locator('dl > div').filter({ hasText: name }).locator('dd').innerText();
const ranking = (name: string) => page.getByRole('region', { name, exact: true }).getByRole('row').allInnerTexts().then((rows) => rows.slice(1).map((r) => r.trim().split(/\s*\t\s*/)));
const stored = () => db.select().from(pageViews).where(eq(pageViews.projectId, project.id)).orderBy(asc(pageViews.at));

/** A browser of someone real, as far as anyone can tell, who arrives through Cloudflare. */
async function visitor(userAgent: string, address: string, country: string, automated = false): Promise<BrowserContext> {
  const context = await browser.newContext({ userAgent, extraHTTPHeaders: { 'cf-connecting-ip': address, 'cf-ipcountry': country } });
  if (!automated) await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  return context;
}

beforeAll(async () => {
  await deleteTestProjects();
  await push(slug, 'next16');
  const page1 = `import Link from 'next/link'; export default function P() { return <Link href="/about?secret=1">About</Link>; }`;
  const change = [
    `sed -i 's#<body>{children}</body>#<body>{children}<script defer src="/_levi/script.js"></script></body>#' app/layout.js`,
    'grep -q _levi app/layout.js',
    'mkdir -p app/links',
    `printf '%s' "$PAGE" > app/links/page.js`,
    'git add --all',
    'git -c user.name=t -c user.email=t@levi.invalid commit -qm "Count visitors"',
    'git branch preview',
  ].join(' && ');
  await docker('exec', '-w', `/test-repos/${slug}`, '-e', `PAGE=${page1}`, WORKER, 'sh', '-c', change);
  // With a folder that is kept, it has every section there is.
  project = await newProject('visits', { storage: ['data'] });
  await deployOk(project);
  await allowEmail(db, EMAIL);
  let link = '';
  const auth = createAuth({ db, masterKey: stack.key, baseUrl: stack.dashboardUrl, onSignInLink: (url) => (link = url) });
  await auth.api.signInMagicLink({ body: { email: EMAIL, callbackURL: '/' }, headers: new Headers() });
  browser = await chromium.launch({ channel: 'chrome' });
  page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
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

it('counts nobody until it is turned on, and then shows what to do', async () => {
  const someone = await visitor(LAPTOP, '198.51.100.1', 'IN');
  const tab = await someone.newPage();
  const problems: string[] = [];
  tab.on('pageerror', (error) => problems.push(error.message));
  const answered = tab.waitForResponse((r) => r.url().endsWith('/_levi/view'));
  await tab.goto(appUrl);
  expect((await answered).status()).toBe(204);
  expect(problems).toEqual([]);
  await someone.close();
  expect(await stored()).toEqual([]);

  await page.goto(`${stack.dashboardUrl}/projects/${slug}`);
  await page.getByRole('navigation', { name: `Project ${slug}` }).getByRole('link', { name: 'Analytics' }).click();
  await page.getByRole('button', { name: 'Turn on analytics' }).click();
  await page.getByText('<script defer src="/_levi/script.js"></script>').waitFor();
  await page.getByText('Waiting for the first visitor').waitFor();
});

it('follows a visitor through a Next.js app', async () => {
  // What it knew about the project is forgotten within seconds.
  await sleep(5_500);
  const someone = await visitor(PHONE, '198.51.100.2', 'IN');
  const tab = await someone.newPage();
  await tab.goto(`${appUrl}/links?token=abc`, { referer: 'https://www.google.com/search?q=private' });
  await waitFor('the first view', async () => (await stored()).length === 1);
  await sleep(2_500);
  await tab.getByRole('link', { name: 'About' }).click();
  await tab.getByRole('button', { name: /clicked/ }).waitFor();
  await waitFor('the second view', async () => (await stored()).length === 2);
  await tab.goBack();
  await waitFor('the third view', async () => (await stored()).length === 3);
  const views = await stored();
  expect(views.map((v) => [v.path, v.source])).toEqual([['/links', 'Google'], ['/about', null], ['/links', null]]);
  expect(views[0]!.seconds).toBeGreaterThanOrEqual(2);
  expect(views[0]!.seconds).toBeLessThan(10);
  expect(new Set(views.map((v) => v.visitor)).size).toBe(1);
  expect(views[0]).toMatchObject({ country: 'IN', browser: 'Chrome', system: 'Android', device: 'Phone' });
  // Nothing that says who it was, and nothing left in the browser.
  expect(JSON.stringify(views)).not.toMatch(/198\.51|token|abc"|secret|private/);
  expect(await someone.cookies()).toEqual([]);
  expect(await tab.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);

  // The page notices the first visitor by itself.
  await page.getByRole('region', { name: 'Pages', exact: true }).waitFor();
  expect(await tile('Here right now')).toBe('1');
  await someone.close();
});

it('shows visitors, pages, sources and countries', async () => {
  const other = await visitor(LAPTOP, '198.51.100.3', 'DE');
  const tab = await other.newPage();
  await tab.goto(`${appUrl}/about?utm_source=newsletter`);
  await waitFor('the view', async () => (await stored()).length === 4);
  await other.close();
  await page.goto(pageUrl);
  expect(await tile('Visitors')).toBe('2');
  expect(await tile('Page views')).toBe('4');
  expect(await tile('Time per visitor')).toMatch(/^\d+s$/);
  expect(await ranking('Pages')).toEqual([['/about', '2', '2'], ['/links', '2', '1']]);
  expect(await ranking('Came from')).toEqual([['Google', '1'], ['newsletter', '1']]);
  expect((await ranking('Countries')).sort()).toEqual([['Germany', '1'], ['India', '1']]);
  expect((await ranking('Devices')).sort()).toEqual([['Computer', '1'], ['Phone', '1']]);
  expect(await page.getByRole('region', { name: 'Visitors per 6 hours' }).getByRole('img').getAttribute('aria-label')).toContain('highest value 4');
  await page.getByRole('link', { name: 'Last 24 hours' }).click();
  await page.getByRole('region', { name: 'Visitors per hour' }).waitFor();

  await page.getByRole('link', { name: 'Projects' }).first().click();
  await page.getByRole('navigation', { name: 'All projects' }).getByRole('link', { name: 'Analytics' }).click();
  const row = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: slug, exact: true }) });
  await row.waitFor();
  expect((await row.getByRole('cell').allInnerTexts()).slice(0, 2)).toEqual(['2', '4']);
  await row.getByRole('link').click();
  await page.waitForURL(`${pageUrl}?range=7d`);
});

it('leaves out bots, previews, other sites and nonsense', async () => {
  const before = (await stored()).length;
  const view = JSON.stringify({ id: 'aaaaaaaaaaaaaaaa', path: '/' });
  const robot = await visitor(LAPTOP, '198.51.100.4', 'IN', true);
  await (await robot.newPage()).goto(appUrl, { waitUntil: 'networkidle' });
  await robot.close();

  const plain = await browser.newContext({ userAgent: LAPTOP });
  const post = async (data: string, headers: Record<string, string> = {}, to = appUrl) => (await plain.request.post(`${to}/_levi/view`, { data, headers })).status();
  expect(await post(view, { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' })).toBe(204);
  expect(await post(view, { 'sec-fetch-site': 'cross-site' })).toBe(204);
  expect(await post('{"id":"x"}')).toBe(204);
  expect(await post(JSON.stringify({ id: 'aaaaaaaaaaaaaaaa', path: `/${'x'.repeat(5_000)}` }))).toBe(413);
  expect(await post(view, {}, stack.dashboardUrl)).toBe(204);
  await deployOk(project, 'preview');
  const previewUrl = `http://${branchHost(slug, 'preview', stack.domain)}:${stack.port}`;
  expect((await plain.request.get(`${previewUrl}/_levi/script.js`)).status()).toBe(200);
  expect(await post(view, {}, previewUrl)).toBe(204);
  // Only those two paths of the dashboard can be reached at an app's address.
  expect((await get(host, '/_levi/other')).status).toBe(404);
  expect((await get(host, '/api/visits/script.js')).status).toBe(404);
  expect((await get(host, '/login')).status).toBe(404);
  expect((await stored()).length).toBe(before);

  // One address cannot send without end.
  const statuses = await Promise.all(Array.from({ length: 140 }, (_, i) => post(JSON.stringify({ id: i.toString(16).padStart(16, 'b'), path: '/flood' }), { 'cf-connecting-ip': '198.51.100.9' })));
  expect(statuses.filter((s) => s === 429).length).toBeGreaterThanOrEqual(20);
  expect(statuses.filter((s) => s === 204).length).toBeGreaterThan(100);
  await db.delete(pageViews).where(eq(pageViews.path, '/flood'));
  await plain.close();
});

it('adds up correctly, and removes what is too old', async () => {
  const [a, b, empty] = [await newProject('visits-a'), await newProject('visits-b'), await newProject('visits-c')];
  await setAnalytics(db, a.id, true);
  const add = (projectId: string, visitor: string, hoursAgo: number, over: Partial<typeof pageViews.$inferInsert> = {}) => {
    const at = new Date(Date.now() - hoursAgo * 3_600_000);
    const id = Math.random().toString(16).slice(2);
    return db.insert(pageViews).values({ projectId, id, visitor, at, seenAt: at, seconds: 30, path: '/', browser: 'Chrome', system: 'Linux', device: 'Computer', ...over });
  };
  await add(a.id, 'one', 1.5, { source: '' });
  await add(a.id, 'one', 1.6, { path: '/x', seconds: 90 });
  await add(a.id, 'two', 30, { source: 'Google' });
  await add(b.id, 'three', 0, { source: 'Google' });
  await add(b.id, 'four', 24 * 40);
  await add(b.id, 'five', 24 * 100);

  const day = await visitReport(db, [a.id], '24h');
  expect(day.totals).toEqual({ visitors: 1, views: 2, seconds: 120 });
  expect(day.now).toBe(0);
  expect(day.views).toHaveLength(24);
  expect(day.views.reduce((sum, p) => sum + (p.value ?? 0), 0)).toBe(2);
  const week = await visitReport(db, [a.id, b.id], '7d');
  expect(week.totals).toEqual({ visitors: 3, views: 4, seconds: 60 });
  expect(week.now).toBe(1);
  expect(week.sources).toEqual([{ name: 'Google', visitors: 2, views: 2 }, { name: '', visitors: 1, views: 1 }]);
  expect(week.projects.get(a.id)).toEqual({ visitors: 2, views: 3, seconds: 75, now: 0 });
  // Before the first view there is nothing to show, not zero.
  const alone = await visitReport(db, [a.id], '7d');
  expect(alone.visitors[0]!.value).toBe(null);
  expect(alone.visitors.at(-1)!.value).toBe(1);
  expect((await visitReport(db, [a.id, b.id], '90d')).totals.visitors).toBe(4);
  for (const ids of [[empty.id], []]) expect((await visitReport(db, ids, '30d')).totals).toEqual({ visitors: 0, views: 0, seconds: null });

  await db.insert(visitorKeys).values({ day: '2020-01-01', key: 'old' }).onConflictDoNothing();
  await removeOldVisits(db, 90);
  expect(await db.$count(pageViews, eq(pageViews.projectId, b.id))).toBe(2);
  const keys = await db.select({ day: sql<string>`${visitorKeys.day}::text` }).from(visitorKeys);
  expect(keys).toEqual([{ day: new Date().toISOString().slice(0, 10) }]);
});

it('fits on a phone, and has no accessibility problems that can be found by a program', async () => {
  const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  for (const width of [360, 375]) {
    await page.setViewportSize({ width, height: 740 });
    for (const [url, count] of [[pageUrl, 7], [`${stack.dashboardUrl}/analytics`, 5]] as const) {
      await page.goto(url);
      await page.getByRole('region', { name: /^Visitors per/ }).getByRole('img').waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), url).toBe(0);
      const labels = await page.getByRole('navigation', { name: 'Sections' }).locator('a > span').evaluateAll((all) => all.map((e) => ({ text: e.textContent, cut: e.scrollWidth > e.clientWidth })));
      expect(labels).toHaveLength(count);
      expect(labels.filter((l) => l.cut), `${width} ${url}`).toEqual([]);
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const url of [pageUrl, `${stack.dashboardUrl}/analytics`, `${stack.dashboardUrl}/projects/${PREFIX}visits-a/analytics`, `${stack.dashboardUrl}/projects/${PREFIX}visits-c/analytics`]) {
      await page.goto(url);
      await page.getByRole('heading', { name: 'Analytics', level: 1 }).waitFor();
      await page.locator('details').evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)));
      await page.evaluate(axe);
      const problems = await page.evaluate(async () => {
        const result = await (window as unknown as { axe: { run(): Promise<{ violations: { id: string; nodes: { target: unknown }[] }[] }> } }).axe.run();
        return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => String(n.target)).join(', ')}`);
      });
      expect(problems, `${colorScheme} ${url}`).toEqual([]);
    }
  }
});

it('stops when it is turned off, and goes with the project', async () => {
  await page.goto(pageUrl);
  await page.getByText('Setup', { exact: true }).click();
  await page.getByRole('button', { name: 'Turn off analytics' }).click();
  await page.getByText('Visitors are no longer counted').waitFor();
  expect(await tile('Page views')).toBe('4');
  await sleep(5_500);
  const late = await visitor(LAPTOP, '198.51.100.7', 'IN');
  await (await late.newPage()).goto(appUrl, { waitUntil: 'networkidle' });
  await late.close();
  expect((await stored()).length).toBe(4);

  const strangers = await (await browser.newContext()).newPage();
  for (const url of [pageUrl, `${stack.dashboardUrl}/analytics`]) {
    await strangers.goto(url);
    expect(new URL(strangers.url()).pathname).toBe('/login');
  }
  await strangers.context().close();
  await deleteTestProjects();
  expect(await stored()).toEqual([]);
});
