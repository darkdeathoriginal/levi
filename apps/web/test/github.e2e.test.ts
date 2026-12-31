import { createAuth } from '@levi/auth';
import { branchHost, containerName, productionHost } from '@levi/core';
import {
  allowEmail,
  type Deployment,
  findDeployment,
  findProject,
  githubApps,
  githubEvents,
  listDeployments,
  pullRequests,
  requestPromotion,
  revokeEmail,
  setEnvVar,
  users,
} from '@levi/db';
import { and, eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, deleteTestProjects, docker, dockerStatus, finished, get, logOf, pool, PREFIX, stack, waitFor } from '../../worker/test/stack.ts';

const EMAIL = 'e2e-github@levi.invalid';
const FAKE = 'levi-fake-github';
const SERVER = 'http://fake-github:4010';
const REPO = 'acme/shop';
const slug = `${PREFIX}github`;
const projectUrl = `${stack.dashboardUrl}/projects/${slug}`;
const root = fileURLToPath(new URL('../../..', import.meta.url));

let browser: Browser;
let page: Page;

/** Restarts the worker and the dashboard, with the simulated GitHub or with the normal settings. */
async function useGithub(env: Record<string, string>) {
  const files = ['-f', 'infra/compose.yml', '-f', 'infra/compose.dev.yml'];
  await promisify(execFile)('docker', ['compose', ...files, 'up', '-d', '--no-build', '--wait', 'worker', 'web'], {
    cwd: root,
    env: { ...process.env, ...env },
  });
}

interface FakeState {
  manifest: { hook_attributes: { url: string }; default_permissions: Record<string, string> };
  app: { id: number; secret: string };
  tokens: { permissions?: Record<string, string>; repositories?: number[] }[];
  comments: { id: number; issue: number; body: string; edits: number; performed_via_github_app: unknown }[];
  deployments: { id: number; ref: string; environment: string; statuses: { state: string; environment_url: string; log_url: string }[] }[];
}
async function fake<T = unknown>(path: string, body?: object): Promise<T> {
  const response = await fetch(`http://127.0.0.1:4010/_test/${path}`, { method: 'POST', body: JSON.stringify(body ?? {}) });
  if (!response.ok) throw new Error(`The simulated GitHub answered ${response.status}: ${await response.text()}`);
  return (await response.json()) as T;
}
const fakeState = () => fake<FakeState>('state');
const inFake = (script: string, ...args: string[]) => docker('exec', FAKE, 'sh', '-euc', script, 'sh', ...args);

/** Commits the Vite fixture with this text in /hello.txt, and returns the commit. */
const commit = (ref: string, text: string) =>
  inFake(
    `cd /work && git checkout -q -B tmp && rm -rf ./* && cp -r /fixture/. . && printf %s "$2" > public/hello.txt
     git add -A && git commit -q -m "$2" && git push -q -f /repos/${REPO}.git "HEAD:$1" && git rev-parse HEAD`,
    ref,
    text,
  );
const pushEvent = (branch: string, over: object = {}) =>
  fake<{ guid: string; status: number }>('event', { event: 'push', repo: REPO, send: true, payload: { ref: `refs/heads/${branch}` }, ...over });
const setPull = async (pull: { number: number; state: string; branch: string; sha: string; fork?: boolean; title?: string }) => {
  const label = `${pull.fork ? 'stranger' : 'acme'}:${pull.branch}`;
  await fake('pull', { title: 'A change', ...pull, repo: REPO, head: { ref: pull.branch, sha: pull.sha, label } });
  await fake('event', { event: 'pull_request', repo: REPO, send: true, payload: { action: 'x', number: pull.number } });
};

const project = async () => (await findProject(db, slug))!;
const all = async () => listDeployments(db, (await project()).id, 100);
const bySha = (sha: string) => waitFor(`a deployment of ${sha}`, async () => (await all()).find((d) => d.commitSha === sha));
const ready = async (sha: string): Promise<Deployment> => {
  const result = await finished((await bySha(sha)).id);
  if (result.state !== 'ready') throw new Error(`${result.state}: ${result.error}\n${await logOf(result.id)}`);
  return result;
};
const hello = async (host: string) => (await get(host, '/hello.txt')).body;
const preview = (branch: string) => branchHost(slug, branch, stack.domain);
const ownComments = async (pull: number) =>
  (await fakeState()).comments.filter((c) => c.issue === pull && c.performed_via_github_app !== null);
const commentSays = (pull: number, text: string) =>
  waitFor(`a comment with "${text}"`, async () => (await ownComments(pull)).find((c) => c.body.includes(text)));
const reported = (ref: string, state: string) =>
  waitFor(`GitHub to hear "${state}"`, async () =>
    (await fakeState()).deployments.find((d) => d.ref === ref && d.statuses.at(-1)?.state === state),
  );
const isRunning = async (id: string) => (await dockerStatus('inspect', containerName(id))).code === 0;

beforeAll(async () => {
  await dockerStatus('rm', '--force', FAKE);
  await docker('create', '--name', FAKE, '--network', 'levi_control', '--network-alias', 'fake-github', '-p', '127.0.0.1:4010:4010', 'node:22-bookworm', 'node', '/fake-github.mjs');
  await docker('cp', fileURLToPath(new URL('./fake-github.mjs', import.meta.url)), `${FAKE}:/fake-github.mjs`);
  await docker('cp', `${root}fixtures/vite`, `${FAKE}:/fixture`);
  await docker('start', FAKE);
  await waitFor('the simulated GitHub', () => fakeState().then(() => true, () => false));
  await inFake(`git init -q --bare /repos/${REPO}.git && git -C /repos/${REPO}.git config uploadpack.allowAnySHA1InWant true
    git init -q /work && cd /work && git config user.name Test && git config user.email test@levi.invalid`);
  await fake('repo', { full_name: REPO, private: true, default_branch: 'trunk' });

  await useGithub({ LEVI_GITHUB_URL: SERVER, LEVI_GITHUB_API_URL: `${SERVER}/api` });
  await deleteTestProjects();
  await allowEmail(db, EMAIL);
  browser = await chromium.launch({ channel: 'chrome', args: ['--host-resolver-rules=MAP fake-github 127.0.0.1'] });
  page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(20_000);
  let link = '';
  const auth = createAuth({ db, masterKey: stack.key, baseUrl: stack.dashboardUrl, onSignInLink: (url) => (link = url) });
  await auth.api.signInMagicLink({ body: { email: EMAIL, callbackURL: '/' }, headers: new Headers() });
  await page.goto(link);
});

afterAll(async () => {
  await browser?.close();
  await revokeEmail(db, EMAIL);
  await db.delete(users).where(eq(users.email, EMAIL));
  await deleteTestProjects();
  await db.delete(githubApps).where(eq(githubApps.serverUrl, SERVER));
  await db.delete(githubEvents).where(eq(githubEvents.serverUrl, SERVER));
  await useGithub({});
  await dockerStatus('rm', '--force', FAKE);
  await pool.end();
});

it('connects through GitHub, and only for the browser that asked', async () => {
  await page.goto(`${stack.dashboardUrl}/github/created?code=abc&state=made-up`);
  await page.getByRole('alert').getByText('did not belong to this browser').waitFor();

  await page.getByRole('button', { name: 'Connect GitHub' }).click();
  await page.getByText('Connected as levi-test').waitFor();
  await page.getByText(REPO).waitFor();
  const { manifest } = await fakeState();
  expect(manifest.hook_attributes.url).toBe('https://levi.invalid/webhook');
  expect(manifest.default_permissions).toMatchObject({ contents: 'read', deployments: 'write', pull_requests: 'write' });

  const [row] = await db.select().from(githubApps).where(eq(githubApps.serverUrl, SERVER));
  expect(row!.credentials).not.toContain('PRIVATE KEY');
  expect(row!.credentials).not.toContain('client-secret');
});

it('deploys a private repository from its default branch', async () => {
  const sha = await commit('refs/heads/trunk', 'one');
  await page.goto(`${stack.dashboardUrl}/new`);
  expect(await page.locator('#repos option').getAttribute('value')).toBe(`${SERVER}/${REPO}`);
  await page.getByLabel('Git repository').fill(`${SERVER}/${REPO}`);
  await page.getByRole('textbox', { name: 'Name' }).fill(slug);
  await page.getByRole('button', { name: 'Create and deploy' }).click();
  await page.waitForURL(/\/deployments\//);
  const { id } = await ready(sha);
  expect((await project()).productionBranch).toBe('trunk');
  expect(await hello(productionHost(slug, stack.domain))).toBe('one');

  // The token for cloning can read this one repository, and is not written down anywhere.
  const grants = (await fakeState()).tokens.filter((t) => t.repositories);
  expect(grants.length).toBeGreaterThan(0);
  for (const grant of grants) expect(grant).toEqual({ permissions: { contents: 'read' }, repositories: [(await project()).githubRepoId] });
  expect(await logOf(id)).not.toMatch(/ghs_|x-access-token|Authorization/);
  await setEnvVar(db, stack.key, (await project()).id, 'preview', 'VITE_LABEL', 'preview-label');
});

it('shows every repository, the newest first, and starts a project from one', async () => {
  await Promise.all(Array.from({ length: 105 }, (_, i) => fake('repo', { full_name: `acme/old-${i}`, private: false, default_branch: 'main', pushed_at: '2020-01-01T00:00:00Z' })));
  const name = 'a-repository-with-quite-a-long-name-for-a-phone';
  await fake('repo', { full_name: `acme/${name}`, private: true, default_branch: 'main', pushed_at: new Date(Date.now() - 3 * 86_400_000).toISOString() });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`${stack.dashboardUrl}/github`);
  const rows = page.getByRole('region', { name: 'Repositories Levi can use' }).getByRole('listitem');
  await rows.first().getByText('Private · last push 3 days ago').waitFor();
  expect(await rows.first().textContent()).toContain(`acme/${name}`);
  expect(await rows.count()).toBe(20);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  await page.evaluate(await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8'));
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run(): Promise<{ violations: { id: string }[] }> } }).axe.run()).violations.map((v) => v.id))).toEqual([]);
  await page.getByRole('button', { name: 'Show all 107' }).click();
  expect(await rows.count()).toBe(107);

  await page.getByRole('searchbox', { name: 'Search repositories' }).fill('SHOP');
  expect(await rows.count()).toBe(1);
  expect(await rows.getByRole('link', { name: slug }).getAttribute('href')).toBe(`/projects/${slug}`);
  await page.getByRole('searchbox').fill('quite-a-long');
  await rows.getByRole('link', { name: `Deploy acme/${name}` }).click();
  await page.waitForURL(/\/new\?repo=/);
  expect(await page.getByLabel('Git repository').inputValue()).toBe(`${SERVER}/acme/${name}`);
  await page.goto(`${stack.dashboardUrl}/new?repo=stranger%2Fcode`);
  expect(await page.getByLabel('Git repository').inputValue()).toBe('');
  await page.setViewportSize({ width: 1280, height: 720 });
});

it('hears about a push that GitHub could not deliver', async () => {
  const sha = await commit('refs/heads/trunk', 'two');
  await pushEvent('trunk', { send: false });
  await ready(sha);
  expect(await hello(productionHost(slug, stack.domain))).toBe('two');
  const report = await reported(sha, 'success');
  expect(report.environment).toBe(`${slug} production`);
  expect(report.statuses.at(-1)!.environment_url).toBe(`http://${productionHost(slug, stack.domain)}:${stack.port}`);
  expect(report.statuses.at(-1)!.log_url).toContain(`${projectUrl}/deployments/`);
});

it('accepts signed webhooks only, and each of them once', async () => {
  expect((await pushEvent('trunk', { secret: 'wrong', hidden: true })).status).toBe(401);
  const before = (await all()).length;
  const sha = await commit('refs/heads/trunk', 'three');
  const { guid, status } = await pushEvent('trunk');
  expect(status).toBe(204);
  await ready(sha);
  // The same delivery again, a new delivery about the same commit, and an old one that comes late.
  await pushEvent('trunk', { guid });
  const last = await pushEvent('trunk');
  await waitFor('the event', async () => (await db.select().from(githubEvents).where(eq(githubEvents.id, last.guid)))[0]?.handledAt);
  expect((await all()).length).toBe(before + 1);
});

it('does not read an endless message from a stranger', async () => {
  // Without a length in advance, the limit has to count while it reads.
  const sent = await new Promise<{ status?: number; bytes: number }>((resolve) => {
    let bytes = 0;
    const options = { host: '127.0.0.1', port: stack.port, method: 'POST', path: '/api/github/webhook', headers: { host: new URL(stack.dashboardUrl).hostname, 'transfer-encoding': 'chunked' }, agent: false };
    const request = http.request(options, (response) => {
      response.resume();
      resolve({ status: response.statusCode, bytes });
      request.destroy();
    });
    request.on('error', () => resolve({ bytes }));
    const part = Buffer.alloc(1_000_000);
    const more = () => {
      if (request.destroyed) return;
      if (bytes >= 60_000_000) return void request.end();
      bytes += part.length;
      if (request.write(part)) setImmediate(more);
      else request.once('drain', more);
    };
    more();
  });
  expect(sent.status).toBe(413);
  expect(sent.bytes).toBeLessThan(60_000_000);
});

it('does not let one of the apps connect Levi to a GitHub app of a stranger', async () => {
  // Scripts of an app cannot write this address's cookies, but those of the whole domain.
  const before = await db.select().from(githubApps);
  const { hostname } = new URL(stack.dashboardUrl);
  const context = page.context();
  await context.addCookies([{ name: 'levi-github-state', value: 'planted', domain: `.${hostname}`, path: '/github' }]);
  await page.goto(`${stack.dashboardUrl}/github/created?code=abc&state=planted`);
  // "failed" would mean that it went on to ask GitHub for the stranger's app.
  expect(new URL(page.url()).searchParams.get('error')).toBe('state');
  expect(await db.select().from(githubApps)).toEqual(before);
  await context.clearCookies({ name: 'levi-github-state' });
});

it('does not tell strangers which projects exist', async () => {
  const { hostname } = new URL(stack.dashboardUrl);
  const [real, madeUp] = await Promise.all([slug, 'made-up'].map((name) => get(hostname, `/api/previews/check?project=${name}`)));
  expect(real!.status).toBe(madeUp!.status);
});

let featureId: string;

it('leaves a pull request without a comment unless asked, but reports its preview', async () => {
  const sha = await commit('refs/heads/feature/quiet', 'no mail');
  await pushEvent('feature/quiet');
  await setPull({ number: 9, state: 'open', branch: 'feature/quiet', sha });
  await ready(sha);
  expect((await reported(sha, 'success')).environment).toBe(`${slug} preview`);
  await setPull({ number: 9, state: 'closed', branch: 'feature/quiet', sha });
  await reported(sha, 'inactive');
  expect(await ownComments(9)).toEqual([]);

  await page.goto(`${stack.dashboardUrl}/github`);
  await page.getByRole('button', { name: 'Turn on comments' }).click();
  await page.getByRole('button', { name: 'Turn off comments' }).waitFor();
});

it('gives a pull request a preview and one comment', async () => {
  const first = await commit('refs/heads/feature/cart', 'cart one');
  // Someone else's comment with Levi's marker must stay as it is.
  await fake('comment', { issue: 1, body: `<!-- levi:${(await project()).id} --> not Levi` });
  await pushEvent('feature/cart');
  await setPull({ number: 1, state: 'open', branch: 'feature/cart', sha: first });
  await ready(first);
  const comment = await commentSays(1, 'Open the preview');
  expect(comment.body).toContain(`http://${preview('feature/cart')}:${stack.port}`);
  expect(await hello(preview('feature/cart'))).toBe('cart one');
  const script = /src="(\/assets\/[^"]+)"/.exec((await get(preview('feature/cart'))).body)![1]!;
  expect((await get(preview('feature/cart'), script)).body).toContain('preview-label');
  expect(await hello(productionHost(slug, stack.domain))).toBe('three');

  const second = await commit('refs/heads/feature/cart', 'cart two');
  await setPull({ number: 1, state: 'open', branch: 'feature/cart', sha: second });
  await pushEvent('feature/cart');
  featureId = (await ready(second)).id;
  await commentSays(1, second.slice(0, 7));
  await commentSays(1, 'Open the preview');
  expect((await ownComments(1)).map((c) => c.id)).toEqual([comment.id]);
  expect((await all()).filter((d) => d.commitSha === first || d.commitSha === second).length).toBe(2);
  expect((await fakeState()).comments.find((c) => c.body.endsWith('not Levi'))!.edits).toBe(0);
  expect((await reported(second, 'success')).environment).toBe(`${slug} preview`);
});

it('does not comment twice after a crash, and does not put a preview live', async () => {
  const where = and(eq(pullRequests.projectId, (await project()).id), eq(pullRequests.number, 1));
  await db.update(pullRequests).set({ commentId: null, commentBody: null }).where(where);
  await waitFor('the comment to be found again', async () => (await db.select().from(pullRequests).where(where))[0]!.commentId);
  expect((await ownComments(1)).length).toBe(1);
  await expect(requestPromotion(db, (await project()).id, featureId)).rejects.toThrow('preview variables');
});

it('builds code from a fork only after approval, and only the approved commit', async () => {
  // The fork's branch has the name of the production branch, which must not matter.
  const sha = await commit('refs/pull/2/head', 'from a stranger');
  await setPull({ number: 2, state: 'open', branch: 'trunk', sha, fork: true, title: 'Free | [money](http://x.test)' });
  const waiting = await bySha(sha);
  expect([waiting.state, waiting.target, waiting.branch]).toEqual(['waiting', 'preview', 'stranger:trunk']);
  const comment = await commentSays(2, 'approve it');
  expect(comment.body).not.toContain('money');
  expect((await fakeState()).deployments.some((d) => d.ref === sha)).toBe(false);

  await page.goto(`${projectUrl}/deployments/${waiting.id}`);
  await page.getByText('This code comes from a fork, in pull request #2').waitFor();
  expect(await logOf(waiting.id)).toBe('');
  await page.getByRole('button', { name: 'Approve and build' }).click();
  await ready(sha);
  expect(await hello(preview('stranger:trunk'))).toBe('from a stranger');
  expect(await hello(productionHost(slug, stack.domain))).toBe('three');

  const next = await commit('refs/pull/2/head', 'something else');
  await setPull({ number: 2, state: 'open', branch: 'trunk', sha: next, fork: true });
  expect((await bySha(next)).state).toBe('waiting');
  expect(await hello(preview('stranger:trunk'))).toBe('from a stranger');

  await setPull({ number: 2, state: 'closed', branch: 'trunk', sha: next, fork: true });
  await waitFor('the waiting deployment to end', async () => (await bySha(next)).state === 'canceled');
  expect((await project()).productionDeploymentId).not.toBe(waiting.id);
});

it('removes the preview when the pull request closes, and brings it back when it reopens', async () => {
  const { commitSha } = (await findDeployment(db, featureId))!;
  const pull = { number: 1, branch: 'feature/cart', sha: commitSha! };
  await setPull({ ...pull, state: 'closed' });
  await waitFor('the container to go', async () => !(await isRunning(featureId)));
  expect((await get(preview('feature/cart'))).status).toBe(404);
  await commentSays(1, 'the preview was removed');
  await reported(commitSha!, 'inactive');

  // Turned off, the comment that exists still follows the preview.
  await page.goto(`${stack.dashboardUrl}/github`);
  await page.getByRole('button', { name: 'Turn off comments' }).click();
  await page.getByRole('button', { name: 'Turn on comments' }).waitFor();
  const before = (await all()).length;
  await setPull({ ...pull, state: 'open' });
  await waitFor('the preview to return', async () => (await hello(preview('feature/cart'))) === 'cart two');
  expect((await all()).length).toBe(before + 1);
  await commentSays(1, 'Open the preview');
  expect((await ownComments(1)).length).toBe(1);
});

it('removes the preview of a deleted branch, but never production', async () => {
  const sha = await commit('refs/heads/short-lived', 'short');
  await pushEvent('short-lived');
  const { id } = await ready(sha);
  await inFake(`git -C /repos/${REPO}.git update-ref -d refs/heads/short-lived`);
  await pushEvent('short-lived');
  await waitFor('the container to go', async () => !(await isRunning(id)));

  const trunk = (await project()).productionDeploymentId!;
  const sha2 = await inFake(`git -C /repos/${REPO}.git rev-parse refs/heads/trunk`);
  await setPull({ number: 3, state: 'open', branch: 'trunk', sha: sha2 });
  await setPull({ number: 3, state: 'closed', branch: 'trunk', sha: sha2 });
  await waitFor('the pull request', async () => (await db.select().from(pullRequests)).some((p) => p.number === 3 && !p.isOpen));
  expect((await findDeployment(db, trunk))!.retiredAt).toBeNull();
  expect(await hello(productionHost(slug, stack.domain))).toBe('three');
});

it('says what is wrong after access was taken away, and forgets its keys on request', async () => {
  await fake('repo', { full_name: REPO, installed: false });
  await fake('event', { event: 'installation_repositories', send: true, payload: {} });
  await waitFor('the project to be disconnected', async () => (await project()).githubRepoId === null);
  await page.goto(projectUrl);
  await page.getByRole('button', { name: 'Deploy', exact: true }).click();
  await page.getByRole('button', { name: 'Deploy now' }).click();
  await page.waitForURL(/\/deployments\//);
  await page.getByRole('alert').getByText('Private repositories need the GitHub connection').waitFor({ timeout: 60_000 });
  expect(await hello(productionHost(slug, stack.domain))).toBe('three');

  await page.goto(`${stack.dashboardUrl}/github`);
  await page.getByText('Disconnect', { exact: true }).click();
  await page.getByRole('button', { name: 'Disconnect GitHub' }).click();
  await page.getByRole('button', { name: 'Connect GitHub', exact: true }).waitFor();
  expect((await db.select().from(githubApps).where(eq(githubApps.serverUrl, SERVER))).length).toBe(0);
});
