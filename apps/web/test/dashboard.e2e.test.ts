import { createAuth } from '@levi/auth';
import { containerName, productionHost } from '@levi/core';
import { allowEmail, findDeployment, findProject, listDeployments, revokeEmail, users } from '@levi/db';
import { eq } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, deleteTestProjects, docker, dockerStatus, get, logOf, pool, PREFIX, push, stack, waitFor } from '../../worker/test/stack.ts';

const EMAIL = 'e2e@levi.invalid';
const slug = `${PREFIX}dashboard`;
const projectUrl = `${stack.dashboardUrl}/projects/${slug}`;
const liveUrl = `http://${productionHost(slug, stack.domain)}:${stack.port}`;
/** Browsers find every name under localhost by themselves. */
const OWN = 'www.e2e-own.localhost';
const BUILD_MS = 10 * 60_000;

let browser: Browser;
let page: Page;
let firstId: string;
const pageErrors: string[] = [];

async function signInLink(email: string): Promise<string> {
  let link = '';
  const auth = createAuth({ db, masterKey: stack.key, baseUrl: stack.dashboardUrl, onSignInLink: (url) => (link = url) });
  await auth.api.signInMagicLink({ body: { email, callbackURL: '/' }, headers: new Headers() });
  return link;
}

async function forgetUser() {
  await revokeEmail(db, EMAIL);
  await db.delete(users).where(eq(users.email, EMAIL));
}

const project = async () => (await findProject(db, slug))!;
const newest = async () => (await listDeployments(db, (await project()).id, 1))[0]!;
const currentId = () => new URL(page.url()).pathname.split('/').pop()!;
const state = (name: string) => page.getByRole('region', { name: 'Deployment' }).getByText(name, { exact: true });

/** What the app itself shows, in a tab of its own. */
async function appText(): Promise<string> {
  const tab = await page.context().newPage();
  try {
    await tab.goto(liveUrl);
    return await tab.locator('#root p').innerText();
  } finally {
    await tab.close();
  }
}

async function pressDeploy() {
  await page.goto(projectUrl);
  await page.getByRole('button', { name: 'Deploy', exact: true }).click();
  await page.getByRole('button', { name: 'Deploy now' }).click();
  await page.waitForURL(/\/deployments\//);
}

/** A page has loaded before its content replaces the placeholder. */
const contentShown = () => page.getByRole('status', { name: 'Loading' }).waitFor({ state: 'hidden' });

beforeAll(async () => {
  await deleteTestProjects();
  await forgetUser();
  await push(slug, 'vite');
  browser = await chromium.launch({ channel: 'chrome' });
  page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (error) => pageErrors.push(error.message));
});

afterAll(async () => {
  await browser?.close();
  await forgetUser();
  await deleteTestProjects();
  await pool.end();
});

it('keeps everyone out who has no session', async () => {
  for (const path of ['/', '/new', `/projects/${slug}`, `/projects/${slug}/settings`]) {
    await page.goto(stack.dashboardUrl + path);
    expect(new URL(page.url()).pathname, path).toBe('/login');
  }
  const log = await page.request.get(`${stack.dashboardUrl}/api/deployments/x/log`);
  expect(log.status()).toBe(401);
});

it('only gives out sign-in links on the server, and only to allowed people', async () => {
  const asked = await page.request.post(`${stack.dashboardUrl}/api/auth/sign-in/magic-link`, {
    data: { email: EMAIL },
    headers: { origin: stack.dashboardUrl },
  });
  expect(asked.status()).toBe(404);

  await page.goto(await signInLink(EMAIL)); // a real link, but the address is not on the list
  await page.goto(stack.dashboardUrl);
  expect(new URL(page.url()).pathname).toBe('/login');
});

it('signs in with a link, once', async () => {
  await allowEmail(db, EMAIL);
  const link = await signInLink(EMAIL);
  await page.goto(link);
  await page.getByRole('heading', { name: 'Projects' }).waitFor();
  await page.getByRole('button', { name: `Account ${EMAIL}` }).waitFor();

  const other = await browser.newContext();
  const second = await other.newPage();
  await second.goto(link);
  await second.goto(stack.dashboardUrl);
  expect(new URL(second.url()).pathname).toBe('/login');
  await other.close();
});

it('explains a mistake and keeps what was entered', async () => {
  await page.goto(`${stack.dashboardUrl}/new`);
  await page.getByLabel('Git repository').fill('http://example.com/My.Shop.git');
  expect(await page.getByLabel('Name', { exact: false }).first().inputValue()).toBe('my-shop');
  await page.getByText('Build settings').click();
  await page.getByLabel('Root directory').fill('some/folder');
  await page.getByRole('button', { name: 'Create and deploy' }).click();
  await page.getByRole('alert').getByText('must start with https://').waitFor();
  expect(await page.getByLabel('Git repository').inputValue()).toBe('http://example.com/My.Shop.git');
  expect(await page.getByLabel('Root directory').inputValue()).toBe('some/folder');
});

it('creates a project and follows its build, also after losing the connection', async () => {
  await page.goto(`${stack.dashboardUrl}/new`);
  await page.getByLabel('Git repository').fill(`file:///test-repos/${slug}`);
  await page.getByText('Environment variables').click();
  await page.getByLabel('Contents of a .env file').fill('VITE_LABEL="first one"\nSECRET_TOKEN=do-not-show-42');
  await page.getByRole('button', { name: 'Create and deploy' }).click();
  await page.waitForURL(/\/deployments\//);
  firstId = currentId();

  const log = page.getByRole('region', { name: 'Build log' });
  await log.getByText('Fetching').waitFor();
  await state('Building').waitFor();
  // What happens when the dashboard is updated during a build.
  await Promise.all([log.getByText('Connection lost').waitFor(), docker('restart', '--time', '1', 'levi-web-1')]);

  await state('Ready').waitFor({ timeout: BUILD_MS });
  await state('Live').waitFor();
  await waitFor('the end of the log', async () => (await log.locator('pre').innerText()).includes('Live at'));
  // Nothing missing, nothing twice.
  expect((await log.locator('pre').textContent())!.trim()).toBe((await logOf(firstId)).trim());
  expect(await appText()).toContain('label first one');
});

it('continues a log after the last part that was seen', async () => {
  const response = await page.request.get(`${stack.dashboardUrl}/api/deployments/${firstId}/log`, {
    headers: { 'Last-Event-ID': '1' },
  });
  const seen = [...(await response.text()).matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1]));
  expect(seen[0]).toBe(2);
  expect(seen).toEqual(seen.map((_, i) => i + 2));
});

it('changes a variable, without ever showing a value', async () => {
  await page.goto(`${projectUrl}/settings`);
  expect(await page.content()).not.toContain('do-not-show-42');
  const variables = page.getByRole('region', { name: 'Environment variables' });
  await page.getByLabel('Name', { exact: true }).fill('BAD-NAME');
  await variables.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('alert').getByText('Invalid environment variable name').waitFor();

  await page.getByLabel('Name', { exact: true }).fill('VITE_LABEL');
  await page.getByLabel('Value').fill('second one');
  await page.getByRole('checkbox', { name: 'Preview' }).uncheck();
  await variables.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('status').getByText('Saved 1 variable').waitFor();
  expect(await page.content()).not.toContain('first one');

  await page.getByRole('button', { name: 'Remove SECRET_TOKEN from preview' }).click();
  await page.getByRole('button', { name: 'Remove SECRET_TOKEN from preview' }).waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Remove SECRET_TOKEN from production' }).waitFor();
});

it('sets the lasting folders of an app, and explains a wrong one', async () => {
  await page.goto(`${projectUrl}/settings`);
  const form = page.locator('form', { has: page.getByLabel('Lasting folders') });
  const save = async (value: string, answer: RegExp) => {
    await form.getByLabel('Lasting folders').fill(value);
    await form.getByRole('button', { name: 'Save' }).click();
    await form.getByText(answer).waitFor();
  };
  await save('data, ../secrets', /Not a folder inside the repository/);
  await save('uploads, data', /Saved/);
  expect((await project())!.storage).toEqual(['data', 'uploads']);
  await page.reload();
  expect(await form.getByLabel('Lasting folders').inputValue()).toBe('data, uploads');
  await page.getByText('Its lasting folders stay on the server').waitFor();
  await save('', /Saved/);
  await waitFor('the change', async () => (await project())!.storage.length === 0);
});

it('adds a domain, says what is missing, and serves the app there', async () => {
  await page.goto(`${projectUrl}/settings`);
  const domains = page.getByRole('region', { name: 'Domains' });
  const add = async (value: string, answer: string | RegExp) => {
    await domains.getByLabel('Domain', { exact: true }).fill(value);
    await domains.getByRole('button', { name: 'Add domain' }).click();
    await domains.getByText(answer).first().waitFor();
  };
  await add('not a domain', /Not a domain name/);
  expect(await domains.getByLabel('Domain', { exact: true }).inputValue()).toBe('not a domain');
  await add(new URL(stack.dashboardUrl).hostname, /belongs to the dashboard/);
  await add(`https://${OWN.toUpperCase()}/`, `Added ${OWN}`);
  await add(OWN, /already belongs to the project/);
  await domains.getByText('Not connected yet').waitFor();
  await domains.getByText(/create an A record/).waitFor();

  // The page looks again by itself. What someone is writing meanwhile has to stay.
  await page.getByLabel('Start command').fill('node half-written');
  await page.waitForTimeout(6_000);
  expect(await page.getByLabel('Start command').inputValue()).toBe('node half-written');

  const tab = await page.context().newPage();
  await tab.goto(`http://${OWN}:${stack.port}`);
  expect(await tab.locator('#root p').innerText()).toBeTruthy();
  await tab.close();
});

it('deploys again, then rolls back and turns automatic promotion on again', async () => {
  await pressDeploy();
  await state('Live').waitFor({ timeout: BUILD_MS });
  expect(await appText()).toContain('label second one');

  await page.goto(projectUrl);
  await page.getByRole('button', { name: 'Roll back', exact: true }).click();
  await page.getByRole('button', { name: 'Roll back to this' }).click();
  await page.getByText('because production was rolled back').waitFor({ timeout: 60_000 });
  expect(await appText()).toContain('label first one');
  expect((await project()).productionDeploymentId).toBe(firstId);
  await page.getByRole('button', { name: /^Actions for/ }).first().click();
  await page.getByRole('button', { name: 'Make live' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Make live' }).waitFor({ state: 'hidden' });

  await page.getByRole('button', { name: 'Turn back on' }).click();
  await page.getByText('because production was rolled back').waitFor({ state: 'detached' });
  expect((await project()).autoPromote).toBe(true);
});

it('cancels a running build', async () => {
  await pressDeploy();
  const id = currentId();
  await page.getByText('pnpm install --frozen-lockfile').waitFor({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Cancel' }).click();
  await state('Canceled').first().waitFor({ timeout: 30_000 });
  expect((await findDeployment(db, id))!.state).toBe('canceled');
  expect((await dockerStatus('inspect', containerName(id))).code).not.toBe(0);
  expect(await appText()).toContain('label first one');
});

it('shows why a build failed, and leaves production alone', async () => {
  await push(slug, 'broken-build');
  await pressDeploy();
  await state('Failed').waitFor({ timeout: BUILD_MS });
  await page.getByRole('alert').getByText('The build command failed with exit code 1').waitFor();
  await page.getByRole('region', { name: 'Build log' }).getByText('does-not-exist').first().waitFor();
  expect(await appText()).toContain('label first one');
});

it('fits on a phone', async () => {
  await page.setViewportSize({ width: 375, height: 700 });
  for (const path of ['', '/deployments', '/metrics', '/analytics', '/new', '/github', ...['', '/deployments', `/deployments/${firstId}`, '/logs', '/metrics', '/analytics', '/settings'].map((p) => `/projects/${slug}${p}`)]) {
    const url = stack.dashboardUrl + path;
    await page.goto(url);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, url).toBe(0);
  }
  // The sections are at the bottom there.
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Overview' }).click();
  await page.waitForURL(projectUrl);
  await page.goto(stack.dashboardUrl);
  // The state of each project is at the right of its name, however long the name or the address is.
  const ends = await page.locator('main li').evaluateAll((rows) =>
    rows.map((row) => {
      const [outer, state] = [row, row.lastElementChild!].map((e) => e.getBoundingClientRect());
      return [Math.round(outer!.right - state!.right), Math.round(state!.top - outer!.top) < 20];
    }),
  );
  expect(ends.length).toBeGreaterThan(0);
  expect(ends).toEqual(ends.map(() => [16, true]));
  await page.setViewportSize({ width: 1280, height: 800 });
});

it('filters deployments, and keeps the filter in the address', async () => {
  await page.goto(`${projectUrl}/deployments`);
  await contentShown();
  const rows = page.getByRole('main').getByRole('listitem');
  const all = await listDeployments(db, (await project()).id, 100);
  expect(await rows.count()).toBe(all.length);
  await page.getByRole('combobox', { name: 'State' }).selectOption('Failed');
  await page.waitForURL(/\?state=failed$/);
  await waitFor('the filtered list', async () => (await rows.count()) === all.filter((d) => d.state === 'failed').length);
  await page.reload();
  expect(await page.getByRole('combobox', { name: 'State' }).inputValue()).toBe('failed');
  await page.getByRole('combobox', { name: 'Target' }).selectOption('Preview');
  await page.getByText('No deployment matches').waitFor();
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.waitForURL(`${projectUrl}/deployments`);

  // Nonsense in the address is not an error.
  for (const query of ['state=nonsense&target=x&before=-1', 'before=99999999999999999999', "branch=%27%22%3Cb%3E"]) {
    expect((await page.goto(`${projectUrl}/deployments?${query}`))!.status(), query).toBe(200);
  }
  await page.goto(`${stack.dashboardUrl}/deployments`);
  await page.getByRole('main').getByRole('listitem').filter({ hasText: slug }).first().waitFor();
});

it('switches projects with the keyboard, and stays in the same section', async () => {
  await page.goto(`${projectUrl}/logs`);
  await page.getByRole('button', { name: `Project ${slug}, switch` }).press('Enter');
  const search = page.getByRole('searchbox', { name: 'Find a project' });
  await search.fill('no-such-project');
  await page.getByText('No project has this name.').waitFor();
  await search.fill(slug);
  await search.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect(await page.evaluate(() => document.activeElement?.getAttribute('href'))).toBe(`/projects/${slug}/logs`);
  await page.keyboard.press('Escape');
  await search.waitFor({ state: 'hidden' });
});

it('remembers the theme and the small sidebar', async () => {
  await page.goto(stack.dashboardUrl);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  // It is put in its place just after it opens. A click before that would miss.
  const openAccount = async () => {
    await page.getByRole('button', { name: /^Account/ }).click();
    await page.locator('[popover][data-placed]').waitFor();
  };
  await openAccount();
  await page.getByRole('radio', { name: 'Dark' }).check({ force: true });
  expect(await background()).toBe('rgb(0, 0, 0)');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Make the sidebar small' }).click();
  await page.reload();
  expect(await background()).toBe('rgb(0, 0, 0)');
  await page.getByRole('link', { name: 'Deployments' }).waitFor();
  await page.getByRole('button', { name: 'Show the sidebar' }).click();
  await openAccount();
  await page.getByRole('radio', { name: 'System' }).check({ force: true });
  expect(await background()).toBe('rgb(250, 250, 250)');
});

it('has no accessibility problems that can be found by a program', async () => {
  const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const path of ['', '/deployments', '/metrics', '/analytics', '/new', '/github', ...['', '/deployments', `/deployments/${firstId}`, '/logs', '/metrics', '/analytics', '/settings'].map((p) => `/projects/${slug}${p}`)]) {
      await page.goto(stack.dashboardUrl + path);
      await contentShown();
      await page.evaluate(axe);
      const problems = await page.evaluate(async () => {
        const result = await (window as unknown as { axe: { run(): Promise<{ violations: { id: string; nodes: { target: unknown }[] }[] }> } }).axe.run();
        return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => String(n.target)).join(', ')}`);
      });
      expect(problems, `${colorScheme} ${path}`).toEqual([]);
    }
  }
  await page.emulateMedia({ colorScheme: null, reducedMotion: null });
});

it('removes a domain', async () => {
  await page.goto(`${projectUrl}/settings`);
  await page.getByRole('button', { name: `Remove ${OWN}` }).click();
  await page.getByRole('button', { name: `Remove ${OWN}` }).waitFor({ state: 'detached' });
  await waitFor('the app to leave', async () => (await get(OWN)).status === 404);
});

it('needs the project name to delete it', async () => {
  await page.goto(`${projectUrl}/settings`);
  await page.getByLabel(`Type ${slug} to confirm`).fill('something else');
  await page.getByRole('button', { name: 'Delete project' }).click();
  await page.getByRole('alert').getByText(`Type "${slug}" to confirm`).waitFor();
  expect(await project()).toBeDefined();
});

it('stops an open page from working once access is taken away', async () => {
  await page.goto(projectUrl);
  const before = (await newest()).id;
  await revokeEmail(db, EMAIL);
  await page.getByRole('button', { name: 'Deploy', exact: true }).click();
  await page.getByRole('button', { name: 'Deploy now' }).click();
  await page.waitForURL(/\/login$/);
  expect((await newest()).id).toBe(before);
});

it('deletes the project and signs out', async () => {
  await allowEmail(db, EMAIL);
  await page.goto(await signInLink(EMAIL));
  await page.goto(`${projectUrl}/settings`);
  await page.getByLabel(`Type ${slug} to confirm`).fill(slug);
  await page.getByRole('button', { name: 'Delete project' }).click();
  await page.getByRole('heading', { name: 'Projects' }).waitFor();
  expect(await page.getByRole('link', { name: slug, exact: true }).count()).toBe(0);
  await waitFor('the app to stop', async () => (await dockerStatus('inspect', containerName(firstId))).code !== 0);

  await page.getByRole('button', { name: /^Account/ }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL(/\/login$/);
  await page.goto(stack.dashboardUrl);
  expect(new URL(page.url()).pathname).toBe('/login');
  expect(pageErrors).toEqual([]);
});
