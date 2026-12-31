import type { GithubAppRecord } from '@levi/db';
import { createPrivateKey, createSign } from 'node:crypto';

export interface RepoName {
  owner: string;
  name: string;
}

export interface RepoInfo {
  id: number;
  fullName: string;
  url: string;
  defaultBranch: string;
  isPrivate: boolean;
  /** Undefined for one without commits. */
  pushedAt: Date | undefined;
}

export interface PullInfo {
  number: number;
  title: string;
  author: string;
  isOpen: boolean;
  headSha: string;
  headBranch: string;
  /** "owner:branch" */
  headLabel: string;
  isFork: boolean;
}

export interface Delivery {
  id: number;
  guid: string;
  event: string;
}

export class GithubError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const isGone = (error: unknown) => error instanceof GithubError && (error.status === 404 || error.status === 410);

type Json = Record<string, unknown>;
const TIMEOUT_MS = 20_000;
const MAX_REPO_PAGES = 30;

export async function githubRequest(apiUrl: string, method: string, path: string, token?: string, body?: Json) {
  const response = await fetch(apiUrl + path, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'levi',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (!response.ok) {
    const reason = (data as { message?: string } | undefined)?.message ?? response.statusText;
    throw new GithubError(response.status, `GitHub answered ${response.status} to ${method} ${path}: ${reason}`);
  }
  return { data, link: response.headers.get('link') ?? '' };
}

/** Proves to GitHub that we are the app. Valid for nine minutes; GitHub allows at most ten. */
export function appToken(app: Pick<GithubAppRecord, 'appId' | 'privateKey'>, now = Date.now()): string {
  const encode = (value: Json) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const seconds = Math.floor(now / 1000);
  // A minute in the past, in case this clock is ahead of GitHub's.
  const content = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iat: seconds - 60, exp: seconds + 540, iss: String(app.appId) })}`;
  return `${content}.${createSign('RSA-SHA256').update(content).sign(createPrivateKey(app.privateKey), 'base64url')}`;
}

interface RawRepo {
  id: number;
  full_name: string;
  html_url: string;
  default_branch: string;
  private: boolean;
  pushed_at?: string | null;
}
const repoInfo = (r: RawRepo): RepoInfo => ({
  id: r.id,
  fullName: r.full_name,
  url: r.html_url,
  defaultBranch: r.default_branch,
  isPrivate: r.private,
  pushedAt: r.pushed_at ? new Date(r.pushed_at) : undefined,
});
const repoPath = ({ owner, name }: RepoName) => `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;

export class GithubClient {
  readonly app: GithubAppRecord;
  readonly #apiUrl: string;
  readonly #tokens = new Map<number, { token: string; expires: number }>();

  constructor(apiUrl: string, app: GithubAppRecord) {
    this.#apiUrl = apiUrl;
    this.app = app;
  }

  async #asApp<T>(method: string, path: string, body?: Json): Promise<{ data: T; link: string }> {
    return (await githubRequest(this.#apiUrl, method, path, appToken(this.app), body)) as { data: T; link: string };
  }

  async #as<T>(installationId: number, method: string, path: string, body?: Json): Promise<{ data: T; link: string }> {
    let known = this.#tokens.get(installationId);
    if (!known || known.expires < Date.now() + 120_000) {
      const { data } = await this.#asApp<{ token: string; expires_at: string }>(
        'POST',
        `/app/installations/${installationId}/access_tokens`,
      );
      known = { token: data.token, expires: Date.parse(data.expires_at) };
      this.#tokens.set(installationId, known);
    }
    try {
      return (await githubRequest(this.#apiUrl, method, path, known.token, body)) as { data: T; link: string };
    } catch (error) {
      // For example after the installation's rights changed. The next call asks for a new one.
      if (error instanceof GithubError && error.status === 401) this.#tokens.delete(installationId);
      throw error;
    }
  }

  /** The repository and the installation that can reach it, or undefined if the app has no access. */
  async findRepo(repo: RepoName): Promise<{ installationId: number; info: RepoInfo } | undefined> {
    try {
      const { data } = await this.#asApp<{ id: number; suspended_at?: string | null }>('GET', `${repoPath(repo)}/installation`);
      if (data.suspended_at) return undefined;
      const found = await this.#as<RawRepo>(data.id, 'GET', repoPath(repo));
      return { installationId: data.id, info: repoInfo(found.data) };
    } catch (error) {
      if (isGone(error)) return undefined;
      throw error;
    }
  }

  /** GitHub gives at most 100 at once, the oldest first. */
  async #reposOf(installationId: number): Promise<RawRepo[]> {
    const page = async (number: number) =>
      (await this.#as<{ total_count: number; repositories: RawRepo[] }>(installationId, 'GET', `/installation/repositories?per_page=100&page=${number}`)).data;
    const first = await page(1);
    const pages = Math.min(Math.ceil(first.total_count / 100), MAX_REPO_PAGES);
    const others = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => page(i + 2)));
    return [first, ...others].flatMap((p) => p.repositories);
  }

  /** Repositories the app may use, those with the newest commits first. */
  async listRepos(): Promise<RepoInfo[]> {
    const { data } = await this.#asApp<{ id: number; suspended_at?: string | null }[]>('GET', '/app/installations?per_page=100');
    const lists = await Promise.all(
      data
        .filter((i) => !i.suspended_at)
        .map((i) => this.#reposOf(i.id)),
    );
    // By number, in case one moved to another page in between.
    const repos = new Map(lists.flat().map((r) => [r.id, repoInfo(r)]));
    return [...repos.values()].sort((a, b) => (b.pushedAt?.getTime() ?? 0) - (a.pushedAt?.getTime() ?? 0) || a.fullName.localeCompare(b.fullName));
  }

  /** A token that can read this one repository and nothing else. */
  async cloneToken(installationId: number, repoId: number): Promise<string> {
    const { data } = await this.#asApp<{ token: string }>('POST', `/app/installations/${installationId}/access_tokens`, {
      repository_ids: [repoId],
      permissions: { contents: 'read' },
    });
    return data.token;
  }

  /** The newest commit of a branch, or undefined if the branch is gone. */
  async branchHead(installationId: number, repo: RepoName, branch: string): Promise<{ sha: string; message: string } | undefined> {
    try {
      // Slashes in the name are part of the path here.
      const path = branch.split('/').map(encodeURIComponent).join('/');
      const { data } = await this.#as<{ commit: { sha: string; commit: { message: string } } }>(
        installationId,
        'GET',
        `${repoPath(repo)}/branches/${path}`,
      );
      return { sha: data.commit.sha, message: data.commit.commit.message.split('\n')[0]! };
    } catch (error) {
      if (isGone(error)) return undefined;
      throw error;
    }
  }

  async pull(installationId: number, repo: RepoName, number: number): Promise<PullInfo> {
    interface RawPull {
      number: number;
      title: string;
      state: string;
      user: { login: string } | null;
      head: { sha: string; ref: string; label: string; repo: { id: number } | null };
      base: { repo: { id: number } };
    }
    const { data } = await this.#as<RawPull>(installationId, 'GET', `${repoPath(repo)}/pulls/${number}`);
    return {
      number: data.number,
      title: data.title,
      author: data.user?.login ?? 'ghost',
      isOpen: data.state === 'open',
      headSha: data.head.sha,
      headBranch: data.head.ref,
      headLabel: data.head.label,
      // A fork that was deleted has no repository any more.
      isFork: data.head.repo?.id !== data.base.repo.id,
    };
  }

  async createDeployment(
    installationId: number,
    repo: RepoName,
    input: { sha: string; environment: string; production: boolean },
  ): Promise<number> {
    const { data } = await this.#as<{ id: number }>(installationId, 'POST', `${repoPath(repo)}/deployments`, {
      ref: input.sha,
      environment: input.environment,
      production_environment: input.production,
      transient_environment: !input.production,
      // Report exactly this commit: do not merge anything into it, and do not wait for other checks.
      auto_merge: false,
      required_contexts: [],
    });
    return data.id;
  }

  async setDeploymentState(
    installationId: number,
    repo: RepoName,
    deploymentId: number,
    input: { state: string; logUrl: string; url?: string; description: string },
  ): Promise<void> {
    await this.#as(installationId, 'POST', `${repoPath(repo)}/deployments/${deploymentId}/statuses`, {
      state: input.state,
      log_url: input.logUrl,
      environment_url: input.url ?? '',
      description: input.description.slice(0, 140),
    });
  }

  /** This app's own comment that contains the marker. Someone else's comment with the same text does not count. */
  async findComment(installationId: number, repo: RepoName, pull: number, marker: string): Promise<number | undefined> {
    const { data } = await this.#as<{ id: number; body?: string; performed_via_github_app?: { id: number } | null }[]>(
      installationId,
      'GET',
      `${repoPath(repo)}/issues/${pull}/comments?per_page=100`,
    );
    return data.find((c) => c.performed_via_github_app?.id === this.app.appId && c.body?.includes(marker))?.id;
  }

  async createComment(installationId: number, repo: RepoName, pull: number, body: string): Promise<number> {
    const { data } = await this.#as<{ id: number }>(installationId, 'POST', `${repoPath(repo)}/issues/${pull}/comments`, { body });
    return data.id;
  }

  async updateComment(installationId: number, repo: RepoName, commentId: number, body: string): Promise<void> {
    await this.#as(installationId, 'PATCH', `${repoPath(repo)}/issues/comments/${commentId}`, { body });
  }

  /** Events GitHub has sent or tried to send, newest first. */
  async listDeliveries(cursor?: string): Promise<{ deliveries: Delivery[]; next: string | undefined }> {
    const { data, link } = await this.#asApp<Delivery[]>(
      'GET',
      `/app/hook/deliveries?per_page=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    const next = /<([^>]+)>;\s*rel="next"/.exec(link)?.[1];
    return { deliveries: data, next: next ? (new URL(next).searchParams.get('cursor') ?? undefined) : undefined };
  }

  async deliveryPayload(id: number): Promise<unknown> {
    const { data } = await this.#asApp<{ request: { payload: unknown } }>('GET', `/app/hook/deliveries/${id}`);
    return data.request.payload;
  }
}
