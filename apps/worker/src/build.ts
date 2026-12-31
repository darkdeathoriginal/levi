import {
  assertBranch,
  assertForkBranch,
  assertRepoUrl,
  type BuildPlan,
  detectBuild,
  DOCKERIGNORE,
  type EnvVars,
  imageTag,
  renderDockerfile,
  type RepoFiles,
  type RuntimeKind,
  SUPPORT_DIR,
  SUPPORT_FILES,
  toShellExports,
} from '@levi/core';
import type { Deployment, Project } from '@levi/db';
import { createHmac } from 'node:crypto';
import { constants, existsSync, readFileSync, realpathSync } from 'node:fs';
import { mkdir, open, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildError, buildOutputFilter } from './build-log.ts';
import type { Config } from './config.ts';
import { exec } from './exec.ts';
import { isNetworkProblem, NetworkProblem, retryNetwork } from './network.ts';

const BUILDER = 'levi';
/** The name buildx gives the container of this builder. */
const BUILDER_CONTAINER = 'buildx_buildkit_levi0';
const CACHE_LIMIT = '15GB';

/**
 * Levi has its own BuildKit container, so builds have a memory limit and a separate cache. It only runs while
 * it is needed, because it takes memory even when nothing is built. The cache stays when it stops.
 */
export class Builder {
  readonly #config: Config;
  readonly #signal: AbortSignal;
  #users = 0;
  #timer: NodeJS.Timeout | undefined;
  /** Starting and stopping, one at a time. */
  #queue: Promise<void> = Promise.resolve();

  constructor(config: Config, signal: AbortSignal) {
    this.#config = config;
    this.#signal = signal;
    // It may still run from before this worker started.
    this.#stopLater();
  }

  #inTurn(task: () => Promise<void>): Promise<void> {
    const result = this.#queue.then(task);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  /** Runs a task that needs the builder. It is started first, and stays on at least until the task ends. */
  async use<T>(signal: AbortSignal, task: () => Promise<T>): Promise<T> {
    this.#users++;
    clearTimeout(this.#timer);
    try {
      await this.#inTurn(() => startBuilder(this.#config, signal));
      return await task();
    } finally {
      this.#users--;
      this.#stopLater();
    }
  }

  #stopLater(): void {
    if (this.#users) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#inTurn(async () => {
        if (this.#users || this.#signal.aborted) return;
        await exec('docker', ['stop', '--time', '10', BUILDER_CONTAINER], { signal: this.#signal, timeoutMs: 60_000 });
        console.log('Nothing to build; the build service is stopped until it is needed');
      }).catch((error: Error) => {
        // Before the first build there is none.
        if (!this.#signal.aborted && !/No such container/i.test(error.message)) console.error('Stopping the build service failed:', error.message);
      });
    }, this.#config.builderIdleMs);
    this.#timer.unref();
  }
}

async function startBuilder(config: Config, signal: AbortSignal): Promise<void> {
  const options = { signal, timeoutMs: 180_000 };
  try {
    await exec('docker', ['buildx', 'inspect', BUILDER, '--bootstrap'], options);
    return;
  } catch {
    signal.throwIfAborted();
  }
  const settings = path.join(config.workDir, 'buildkitd.toml');
  await writeFile(settings, `[worker.oci]\n  gc = true\n  maxUsedSpace = "${CACHE_LIMIT}"\n`);
  const memory = `${config.buildMemoryMb}m`;
  await exec(
    'docker',
    [
      ...['buildx', 'create', '--name', BUILDER, '--driver', 'docker-container', '--buildkitd-config', settings],
      ...['--driver-opt', `memory=${memory}`, '--driver-opt', `memory-swap=${memory}`],
      // A quarter of the usual weight: when the processor is busy, running apps go before builds.
      ...['--driver-opt', 'cpu-shares=256', '--bootstrap'],
    ],
    options,
  );
}

/** Makes room. The next builds take longer, because they download and compile more again. */
export async function clearBuildCache(signal: AbortSignal): Promise<void> {
  await exec('docker', ['buildx', 'prune', '--builder', BUILDER, '--force', '--max-used-space', '3GB'], { signal, timeoutMs: 600_000 });
}

export interface Checkout {
  dir: string;
  commitSha: string;
  commitMessage: string;
}

/** Through the environment, so the token is in no argument list and no file, and goes to GitHub only. */
function gitAccess(config: Config, token: string | undefined): Record<string, string> {
  if (!token) return {};
  const login = Buffer.from(`x-access-token:${token}`).toString('base64');
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `http.${config.githubUrl}/.extraheader`,
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${login}`,
  };
}

function describeFetchError(message: string, branch: string): string {
  // Git asks for a login when a repository is missing, so that private names stay hidden.
  if (/could not read Username|Authentication failed|Repository not found/i.test(message)) {
    return 'The repository does not exist, or Levi may not read it. Private repositories need the GitHub connection';
  }
  if (message.includes("couldn't find remote ref")) return `The repository has no branch "${branch}"`;
  return message;
}

/** Fetches one commit into a new folder. */
export async function checkout(
  config: Config,
  project: Project,
  deployment: Deployment,
  dir: string,
  signal: AbortSignal,
  log: (line: string) => void,
  token?: string,
): Promise<Checkout> {
  assertRepoUrl(project.repoUrl, { allowFile: config.allowFileRepos, githubUrl: config.githubUrl });
  if (deployment.forkPull === null) assertBranch(deployment.branch);
  else assertForkBranch(deployment.branch);
  if (deployment.forkPull !== null && !deployment.commitSha) throw new Error('A deployment from a fork needs its commit');
  const git = (...args: string[]) => exec('git', ['-C', dir, ...args], { signal, timeoutMs: 300_000, env: gitAccess(config, token) });
  await mkdir(dir, { recursive: true });
  await git('init', '--quiet');
  const ref = deployment.commitSha ?? `refs/heads/${deployment.branch}`;
  const fetchCommit = async () => {
    try {
      await git('fetch', '--quiet', '--depth', '1', '--no-tags', '--', project.repoUrl, ref);
    } catch (error) {
      const { message } = error as Error;
      throw isNetworkProblem(message) ? new NetworkProblem(message) : new Error(describeFetchError(message, deployment.branch));
    }
  };
  await retryNetwork(fetchCommit, signal, log);
  await git('checkout', '--quiet', '--detach', 'FETCH_HEAD');
  const [commitSha, commitMessage] = (await git('log', '-1', '--format=%H%n%s')).split('\n');
  return { dir, commitSha: commitSha!, commitMessage: commitMessage ?? '' };
}

/** Reads files of a checkout, and refuses symlinks that point outside it. */
export function repoFiles(dir: string): RepoFiles {
  const root = realpathSync(dir);
  const resolve = (file: string) => {
    const full = path.join(root, file);
    if (!existsSync(full)) return undefined;
    const real = realpathSync(full);
    return real.startsWith(root + path.sep) ? real : undefined;
  };
  return {
    exists: (file) => resolve(file) !== undefined,
    read: (file) => {
      const full = resolve(file);
      return full === undefined ? undefined : readFileSync(full, 'utf8');
    },
  };
}

/**
 * What a build says about its result. The build can write anything there, also a link to a file of the worker, so
 * links are not followed, and what it says is never shown.
 */
export async function readKind(file: string): Promise<RuntimeKind> {
  const start = Buffer.alloc(16);
  let length = 0;
  try {
    // Without waiting, or a pipe would keep the worker here for good.
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if ((await handle.stat()).isFile()) length = (await handle.read(start, 0, start.length, 0)).bytesRead;
    } finally {
      await handle.close();
    }
  } catch {
    // Handled below, like any other result that makes no sense.
  }
  const kind = start.toString('utf8', 0, length);
  if (kind !== 'server' && kind !== 'static') throw new Error('The build did not leave a valid result');
  return kind;
}

export interface BuildInput {
  config: Config;
  project: Project;
  deployment: Deployment;
  env: EnvVars;
  /** A private folder for this deployment. The checkout is in its "source" folder. */
  jobDir: string;
  sourceDir: string;
  signal: AbortSignal;
  log: (line: string) => void;
}

export interface BuildResult {
  image: string;
  kind: RuntimeKind;
  plan: BuildPlan;
}

export async function buildImage(input: BuildInput): Promise<BuildResult> {
  const { config, project, deployment, env, jobDir, sourceDir, signal, log } = input;
  const plan = detectBuild(repoFiles(sourceDir), project);
  log(`Detected ${plan.framework} with ${plan.packageManager}, Node ${plan.nodeMajor}`);
  if (plan.startCommand) log(`It will be started with: ${plan.startCommand.replace(/^set -e\n/, '').replaceAll('\n', ' && ')}`);

  const support = path.join(sourceDir, SUPPORT_DIR);
  await rm(support, { recursive: true, force: true });
  await mkdir(support);
  for (const [name, content] of Object.entries(SUPPORT_FILES)) await writeFile(path.join(support, name), content);

  const dockerfile = path.join(jobDir, 'Dockerfile');
  const secrets = path.join(jobDir, 'env');
  const meta = path.join(jobDir, 'meta');
  const exports = toShellExports(env);
  const heapMb = Math.floor((config.buildMemoryMb / config.buildSlots) * 0.75);
  await writeFile(dockerfile, renderDockerfile(plan, { projectId: project.id, heapMb, isFork: deployment.forkPull !== null, storage: project.storage }));
  // BuildKit uses this file instead of any .dockerignore in the repository.
  await writeFile(`${dockerfile}.dockerignore`, DOCKERIGNORE);
  await writeFile(secrets, exports, { mode: 0o600 });

  // What already worked comes from the cache, so another attempt goes on where the last one failed.
  const build = async (args: string[], outputFilter?: () => (line: string) => void) => {
    const common = [
      ...['buildx', 'build', '--builder', BUILDER, '--progress', 'plain', '--provenance=false'],
      ...['--file', dockerfile, '--secret', `id=env,src=${secrets}`],
      // Secrets are not part of BuildKit's cache key. A keyed hash makes changed values count.
      ...['--build-arg', `LEVI_ENV_HASH=${createHmac('sha256', config.masterKey).update(exports).digest('hex')}`],
      ...['--build-arg', `LEVI_DEPLOYMENT_ID=${deployment.id}`],
    ];
    const attempt = async () => {
      try {
        await exec('docker', [...common, ...args, sourceDir], { signal, timeoutMs: config.buildTimeoutMs, onLine: outputFilter?.() });
      } catch (error) {
        throw buildError((error as Error).message, config.buildMemoryMb);
      }
    };
    await retryNetwork(attempt, signal, log);
  };

  // The first run does the work and reports what came out; the second packs it from the cache.
  const filter = () => buildOutputFilter({ install: plan.installCommand, build: plan.buildCommand ?? '' }, log);
  await build(['--target', 'meta', '--output', `type=local,dest=${meta}`], filter);
  const kind = await readKind(path.join(meta, 'kind'));

  log('Packing the image');
  const image = imageTag(project.slug, deployment.id);
  await build(['--target', kind, '--label', 'levi.managed=1', '--tag', image, '--load']);
  return { image, kind, plan };
}
