// Helpers for the end-to-end tests. They need the local stack: pnpm stack:up
import { isFinished } from '@levi/core';
import {
  connect,
  createDeployment,
  createProject,
  type Deployment,
  findDeployment,
  findProject,
  loadEverything,
  type NewProject,
  type Project,
  readLog,
  requestProjectDeletion,
} from '@levi/db';
import { execFile } from 'node:child_process';
import dns from 'node:dns';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { localStack } from '@levi/cli';

const run = promisify(execFile);

// Browsers find *.localhost by themselves. For other programs it depends on the system, and even on its DNS server.
const { lookup } = dns.promises;
dns.promises.lookup = ((name: string, options?: dns.LookupOptions) =>
  lookup(name.endsWith('.localhost') ? '127.0.0.1' : name, options ?? {})) as typeof lookup;

export const WORKER = 'levi-worker-1';
/** Every project of these tests starts with this, so clean-up never touches another project. */
export const PREFIX = 'e2e-';

export const stack = localStack();
export const { db, pool } = connect(stack.databaseUrl);

export async function docker(...args: string[]): Promise<string> {
  return (await run('docker', args, { maxBuffer: 64 * 1024 * 1024 })).stdout.trim();
}

/** Like `docker`, for commands that are expected to fail. */
export async function dockerStatus(...args: string[]): Promise<{ code: number; output: string }> {
  try {
    return { code: 0, output: await docker(...args) };
  } catch (error) {
    const e = error as { code: number; stdout: string; stderr: string };
    return { code: e.code, output: `${e.stdout}${e.stderr}` };
  }
}

/** Replaces the whole repository with a fixture and commits it to a branch. */
export async function push(repo: string, fixture: string, branch = 'main'): Promise<void> {
  const dir = `/test-repos/${repo}`;
  const source = fileURLToPath(new URL(`../../../fixtures/${fixture}`, import.meta.url));
  const inside = (...args: string[]) => docker('exec', '-w', dir, WORKER, ...args);
  await docker('exec', WORKER, 'git', 'init', '--quiet', '--initial-branch=main', dir);
  await inside('git', 'checkout', '--quiet', '-B', branch);
  await inside('find', '.', '-mindepth', '1', '-maxdepth', '1', '!', '-name', '.git', '-exec', 'rm', '-rf', '{}', '+');
  await docker('cp', `${source}/.`, `${WORKER}:${dir}`);
  await inside('git', 'add', '--all');
  const author = ['-c', 'user.name=Levi tests', '-c', 'user.email=tests@levi.invalid'];
  await inside('git', ...author, 'commit', '--quiet', '--allow-empty', '-m', `Use ${fixture}`);
}

export async function newProject(name: string, over: Partial<NewProject> = {}): Promise<Project> {
  const slug = PREFIX + name;
  return createProject(db, { slug, repoUrl: `file:///test-repos/${slug}`, ...over }, { allowFile: true });
}

export async function waitFor<T>(what: string, check: () => Promise<T | undefined | false>, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(200);
  }
}

export async function logOf(id: string): Promise<string> {
  return (await readLog(db, id)).map((c) => c.text).join('');
}

export const finished = (id: string): Promise<Deployment> =>
  waitFor(
    `deployment ${id}`,
    async () => {
      const deployment = await findDeployment(db, id);
      return deployment && isFinished(deployment.state) ? deployment : undefined;
    },
    14 * 60_000,
  );

export async function deploy(project: Project, branch?: string): Promise<Deployment> {
  return finished((await createDeployment(db, stack.key, project, { branch })).id);
}

/** Deploys and fails the test with the build log if it did not become ready. */
export async function deployOk(project: Project, branch?: string): Promise<Deployment> {
  const deployment = await deploy(project, branch);
  if (deployment.state !== 'ready') {
    await sleep(500);
    throw new Error(`Deployment is ${deployment.state}: ${deployment.error}\n${(await logOf(deployment.id)).slice(-6000)}`);
  }
  return deployment;
}

export const production = async (project: Project) => (await findProject(db, project.slug))!.productionDeploymentId;

export interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** Goes through Traefik. The address is fixed, because not every system resolves *.localhost. */
export function get(host: string, path = '/', accept = '*/*'): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const options = { host: '127.0.0.1', port: stack.port, path, headers: { host, accept }, agent: false };
    const request = http.get(options, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (c: Buffer) => chunks.push(c));
      response.on('error', reject);
      response.on('end', () =>
        resolve({ status: response.statusCode!, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') }),
      );
    });
    request.setTimeout(30_000, () => request.destroy(new Error('No answer within 30 seconds')));
    request.on('error', reject);
  });
}

/** Sends requests without a break until stopped, and reports every one that failed. */
export function traffic(host: string, path: string) {
  const failures: string[] = [];
  const bodies = new Set<string>();
  let count = 0;
  let active = true;
  const client = async () => {
    while (active) {
      count++;
      try {
        const reply = await get(host, path);
        if (reply.status === 200) bodies.add(reply.body);
        else failures.push(`status ${reply.status}`);
      } catch (error) {
        failures.push((error as Error).message);
      }
      await sleep(10);
    }
  };
  const clients = Array.from({ length: 8 }, client);
  return {
    async stop() {
      active = false;
      await Promise.all(clients);
      return { count, failures, bodies: [...bodies] };
    },
  };
}

/** The real "levi" command of a server, pointed at the local stack. */
export async function levi(...args: string[]): Promise<{ code: number; output: string }> {
  const env = { ...process.env, LEVI_OVERLAY: 'compose.dev.yml' };
  try {
    const { stdout, stderr } = await run('bash', ['infra/server/levi', ...args], { cwd: root, env });
    return { code: 0, output: stdout + stderr };
  } catch (error) {
    const e = error as { code: number; stdout: string; stderr: string };
    return { code: e.code, output: e.stdout + e.stderr };
  }
}

const root = fileURLToPath(new URL('../../..', import.meta.url));

export async function deleteTestProjects(): Promise<void> {
  const mine = async () => (await loadEverything(db)).filter((p) => p.slug.startsWith(PREFIX));
  for (const p of await mine()) await requestProjectDeletion(db, p.id);
  await waitFor('the test projects to be deleted', async () => (await mine()).length === 0, 180_000);
  const volumes = await docker('volume', 'ls', '--filter', 'label=levi.data=1', '--format', '{{.Name}} {{.Label "levi.project"}}');
  for (const line of volumes.split('\n')) {
    const [volume, slug] = line.trim().split(' ');
    if (volume && slug?.startsWith(PREFIX)) await docker('volume', 'rm', volume);
  }
  await docker('exec', WORKER, 'sh', '-c', `rm -rf /test-repos/${PREFIX}*`);
}
