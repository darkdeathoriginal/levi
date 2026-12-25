// The page that looks into the SQLite files of an app.
import { createAuth } from '@levi/auth';
import { containerName, productionHost, volumeName } from '@levi/core';
import { allowEmail, findProject, projects, revokeEmail, users } from '@levi/db';
import { eq } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, deleteTestProjects, deployOk, docker, dockerStatus, get, newProject, pool, PREFIX, push, stack, traffic } from '../../worker/test/stack.ts';

const EMAIL = 'e2e-database@levi.invalid';
const slug = `${PREFIX}database`;
const host = productionHost(slug, stack.domain);
const address = (query: Record<string, string> = {}) => `${stack.dashboardUrl}/projects/${slug}/database?${new URLSearchParams(query)}`;

/** Runs as the app, in its own container. */
const FILL = `
const { DatabaseSync } = require('node:sqlite');
const { mkdirSync, writeFileSync } = require('node:fs');
mkdirSync('data/shop', { recursive: true });
const db = new DatabaseSync('data/shop/shop.db');
db.exec(\`
  create table "Customer ""list""" (id integer primary key, "full name" text, big integer, price real, photo blob, note text);
  create view "Expensive" as select id, price from "Customer ""list""" where price > 115;
  create view "Slow" as with recursive n(x) as (select 1 union all select x + 1 from n) select x from n where x < 0;
  create view "Endless" as with recursive n(x) as (select 1 union all select x + 1 from n) select x from n;
  create table empty (a);
\`);
const add = db.prepare('insert into "Customer ""list""" values (?, ?, ?, ?, ?, ?)');
for (let i = 1; i <= 120; i++) add.run(i, 'Customer ' + i, 9007199254740993n, i + 0.5, i === 1 ? new Uint8Array(3000) : null, i === 2 ? '<img src=x onerror="window.hacked = 1">' : i === 3 ? 'x'.repeat(5000) : '');
db.close();
writeFileSync('data/broken.db', Buffer.concat([Buffer.from('SQLite format 3\\0'), Buffer.alloc(5000, 7)]));
writeFileSync('data/not-a-database.db', 'hello');
`;

let browser: Browser;
let page: Page;
let container: string;

const cells = async (row: number) => (await page.getByRole('row').nth(row).getByRole('cell').allInnerTexts()).slice(1);
const open = async (query: Record<string, string>) => {
  await page.goto(address(query));
  await page.getByRole('status', { name: 'Loading' }).waitFor({ state: 'hidden' });
};
const readers = () => docker('ps', '--all', '--quiet', '--filter', 'name=levi-database-');

async function forgetUser() {
  await revokeEmail(db, EMAIL);
  await db.delete(users).where(eq(users.email, EMAIL));
}

beforeAll(async () => {
  await deleteTestProjects();
  await forgetUser();
  await push(slug, 'node-server');
  container = containerName((await deployOk(await newProject('database', { storage: ['data'] }))).id);
  await docker('exec', container, 'node', '-e', FILL);
  await newProject('without-files');

  browser = await chromium.launch({ channel: 'chrome' });
  page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(20_000);
  await allowEmail(db, EMAIL);
  let link = '';
  const auth = createAuth({ db, masterKey: stack.key, baseUrl: stack.dashboardUrl, onSignInLink: (url) => (link = url) });
  await auth.api.signInMagicLink({ body: { email: EMAIL, callbackURL: '/' }, headers: new Headers() });
  await page.goto(link);
}, 10 * 60_000);

afterAll(async () => {
  await browser?.close();
  await forgetUser();
  await deleteTestProjects();
  await pool.end();
});

it('is only for people who are signed in', async () => {
  const other = await (await browser.newContext()).newPage();
  await other.goto(address());
  expect(new URL(other.url()).pathname).toBe('/login');
  await other.context().close();
});

it('is offered for projects that keep files', async () => {
  const links = page.getByRole('navigation', { name: /^Project / }).getByRole('link', { name: 'Database' });
  await page.goto(`${stack.dashboardUrl}/projects/${PREFIX}without-files`);
  await page.getByRole('heading', { name: `${PREFIX}without-files` }).waitFor();
  expect(await links.count()).toBe(0);
  await page.goto(`${stack.dashboardUrl}/projects/${slug}`);
  await links.click();
  await page.getByRole('heading', { name: 'Database' }).waitFor();
});

it('finds the databases and shows the rows of a table', async () => {
  await get(host, '/visit');
  await open({});
  const files = await page.getByRole('combobox', { name: 'Database' }).getByRole('option').allInnerTexts();
  expect(files.map((f) => f.replace(/ \(.*/, ''))).toEqual(['data/broken.db', 'data/visits.db', 'data/shop/shop.db']);

  // It is in use, with changes that are not in the file itself yet.
  await page.getByRole('combobox', { name: 'Database' }).selectOption('data/visits.db');
  await page.getByRole('region', { name: 'visits' }).waitFor();
  expect(await cells(1)).toEqual(['now']);
  await page.getByText('1 to 1 of 1 row').waitFor();
});

it('turns pages, sorts and searches', async () => {
  await open({ file: 'data/shop/shop.db' });
  const tables = page.getByRole('navigation', { name: 'Tables' }).getByRole('link');
  expect(await tables.allInnerTexts()).toEqual(['Customer "list"', 'empty', 'Endless (view)', 'Expensive (view)', 'Slow (view)']);
  await page.getByText('1 to 50 of 120 rows').waitFor();
  // Exact, although JavaScript would round the number.
  expect(await cells(1)).toEqual(['1', 'Customer 1', '9007199254740993', '1.5', 'Binary data, 3.0 kB', 'Empty text']);

  await page.getByRole('link', { name: 'Next' }).click();
  await page.getByText('51 to 100 of 120 rows').waitFor();
  await page.getByRole('link', { name: 'Next' }).click();
  await page.getByText('101 to 120 of 120 rows').waitFor();
  expect(await page.getByRole('link', { name: 'Next' }).count()).toBe(0);

  await page.getByRole('link', { name: 'price' }).click();
  await page.getByText('1 to 50 of 120 rows').waitFor();
  await page.getByRole('link', { name: 'price' }).click();
  await page.locator('th[aria-sort=descending]').waitFor();
  expect((await cells(1))[1]).toBe('Customer 120');

  await page.getByRole('searchbox').fill('CUSTOMER 11');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByText('1 to 11 of 11 rows').waitFor(); // 11 and 110 to 119
  expect((await cells(1))[1]).toBe('Customer 119');
  await page.getByRole('searchbox').fill(`%' or 1=1 --`);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByText('Nothing in Customer "list" contains').waitFor();
});

it('shows a whole row, and never runs what is in the data', async () => {
  await open({ file: 'data/shop/shop.db' });
  await page.getByRole('button', { name: 'Show row 3 in full' }).click();
  const row = page.getByRole('dialog', { name: 'Whole row' });
  await row.getByText('The first 2,000 of 5,000 characters').waitFor();
  await row.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Show row 2 in full' }).click();
  await row.getByText('<img src=x').waitFor();
  expect(await page.evaluate(() => (window as { hacked?: number }).hacked)).toBeUndefined();

  await page.addScriptTag({ content: await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8') });
  const problems = await page.evaluate(async () => {
    const { violations } = await (window as unknown as { axe: { run(): Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe.run();
    return violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`);
  });
  expect(problems).toEqual([]);
});

it('explains what it cannot read, and does not read forever', async () => {
  await open({ file: 'data/broken.db' });
  await page.getByText('SQLite says:').waitFor();
  await open({ file: '../../etc/passwd' });
  await page.getByText('There is no database "../../etc/passwd" any more.').waitFor();
  await open({ file: 'data/shop/shop.db', table: 'gone' });
  await page.getByText('There is no table "gone" in this database.').waitFor();
  await open({ file: 'data/shop/shop.db', table: 'empty' });
  await page.getByText('This table is empty.').waitFor();

  await open({ file: 'data/shop/shop.db', table: 'Slow' });
  await page.getByText('Reading took longer than 4 seconds.').waitFor();
  await page.getByRole('link', { name: 'Expensive (view)' }).click();
  await page.getByText('1 to 6 of 6 rows').waitFor();
  // The rows are there, only counting them all is not possible.
  await open({ file: 'data/shop/shop.db', table: 'Endless' });
  await page.getByText('1 to 50', { exact: true }).waitFor();
  expect(await readers()).toBe('');
});

it('does not disturb the app, and changes nothing', async () => {
  const sums = () => docker('exec', container, 'sha256sum', 'data/shop/shop.db', 'data/broken.db');
  const before = await sums();
  const requests = traffic(host, '/visit');
  for (let i = 0; i < 3; i++) await open({ file: 'data/visits.db' });
  const { failures, bodies } = await requests.stop();
  expect(failures).toEqual([]);
  expect(bodies.length).toBeGreaterThan(5);
  expect(await sums()).toBe(before);
});

it('does not make a folder that no version has used yet', async () => {
  const { id } = (await findProject(db, slug))!;
  await db.update(projects).set({ storage: ['data', 'later'] }).where(eq(projects.id, id));
  await open({ file: 'data/visits.db' });
  await page.getByRole('region', { name: 'visits' }).waitFor();
  expect((await dockerStatus('volume', 'inspect', volumeName(id, 'later'))).code).not.toBe(0);
});

it('answers nobody but the dashboard', async () => {
  const ask = (from: string, url: string) =>
    dockerStatus('exec', from, 'node', '-e', `fetch('${url}', { method: 'POST', body: '{}', signal: AbortSignal.timeout(3000) }).then((r) => console.log(r.status), () => process.exit(7))`);
  expect((await ask('levi-web-1', 'http://worker:3001/database')).output).toBe('401');
  expect((await ask(container, 'http://worker:3001/database')).code).toBe(7);
  expect((await ask(container, 'http://levi-worker-1:3001/database')).code).toBe(7);
});
