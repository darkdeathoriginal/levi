import { branchHost, githubRepo, publicUrl } from '@levi/core';
import {
  activeProjects,
  type Db,
  deployCommit,
  type Deployment,
  deploymentsToReport,
  findLiveHost,
  finishEvent,
  type GithubEvent,
  hasOtherOpenPull,
  linkProject,
  loadGithubApp,
  openEvents,
  type Project,
  pruneEvents,
  hasPullComments,
  pullsToComment,
  recordEvent,
  retireBranch,
  saveComment,
  savePull,
  saveReport,
  unknownEvents,
} from '@levi/db';
import { commentMarker, type Delivery, GithubClient, isGone, isPublicAddress, readEvent, renderComment, type RepoName } from '@levi/github';
import type { Config } from './config.ts';

/** Without webhooks, fetching events is the only way to hear about a push. Otherwise it catches missed ones. */
const POLL_WITHOUT_WEBHOOKS_MS = 10_000;
const POLL_WITH_WEBHOOKS_MS = 60_000;
const MAX_PAGES = 5;
const KEEP_EVENTS_MS = 30 * 24 * 60 * 60_000;

type LinkedProject = Project & { githubRepoId: number; githubInstallationId: number };
const isLinked = (p: Project): p is LinkedProject => p.githubRepoId !== null && p.githubInstallationId !== null;

/**
 * Keeps Levi and GitHub in step. An event only says what to look at: the current state is then read from
 * GitHub, so late, repeated and reordered events all end in the same result.
 */
export class GithubSync {
  readonly #config: Config;
  readonly #db: Db;
  #client: GithubClient | undefined;
  /** Projects whose link was checked since the last change to the app's installations. */
  readonly #checked = new Set<string>();
  readonly #later = new Map<string, { at: number; delay: number }>();
  #pollAt = 0;

  constructor(config: Config, db: Db) {
    this.#config = config;
    this.#db = db;
  }

  async #connect(): Promise<GithubClient | undefined> {
    const app = await loadGithubApp(this.#db, this.#config.masterKey, this.#config.githubUrl);
    if (!app) this.#client = undefined;
    else if (this.#client?.app.appId !== app.appId || this.#client.app.privateKey !== app.privateKey) {
      this.#client = new GithubClient(this.#config.githubApiUrl, app);
      this.#checked.clear();
      this.#later.clear();
      this.#pollAt = 0;
    }
    return this.#client;
  }

  /** Runs one task. If it fails, it alone is tried again later, with growing pauses. */
  async #attempt(name: string, task: () => Promise<void>): Promise<void> {
    const later = this.#later.get(name);
    if (later && later.at > Date.now()) return;
    try {
      await task();
      this.#later.delete(name);
    } catch (error) {
      const delay = Math.min((later?.delay ?? 5_000) * 2, 600_000);
      this.#later.set(name, { at: Date.now() + delay, delay });
      console.error(`GitHub, ${name}:`, (error as Error).message);
    }
  }

  async step(): Promise<void> {
    const client = await this.#connect();
    if (!client) return;
    await this.#link(client);
    await this.#attempt('fetching events', () => this.#poll(client));
    for (const event of await openEvents(this.#db, this.#config.githubUrl)) {
      const error = await this.#handle(client, event).then(() => undefined, (e: Error) => e.message);
      if (error) console.error(`GitHub, ${event.kind} ${event.subject ?? ''}:`, error);
      await finishEvent(this.#db, event, error);
    }
    await this.#report(client);
    await this.#comment(client);
  }

  /** A token for cloning, or undefined for a repository the app does not reach. */
  async cloneToken(project: Project): Promise<string | undefined> {
    if (!isLinked(project)) return undefined;
    const client = await this.#connect();
    return client?.cloneToken(project.githubInstallationId, project.githubRepoId);
  }

  #repo(project: Project): RepoName | undefined {
    return githubRepo(project.repoUrl, this.#config.githubUrl);
  }

  async #link(client: GithubClient): Promise<void> {
    for (const project of await activeProjects(this.#db)) {
      const repo = this.#repo(project);
      if (!repo || this.#checked.has(project.id)) continue;
      await this.#attempt(`connecting ${project.slug}`, async () => {
        const found = await client.findRepo(repo);
        if (found) await linkProject(this.#db, project.id, { repoId: found.info.id, installationId: found.installationId });
        else if (isLinked(project)) await linkProject(this.#db, project.id, null);
        if (Boolean(found) !== isLinked(project)) console.log(`${project.slug}: ${found ? 'connected to' : 'no longer reachable on'} GitHub`);
        this.#checked.add(project.id);
      });
    }
  }

  async #poll(client: GithubClient): Promise<void> {
    if (Date.now() < this.#pollAt) return;
    const hasWebhooks = isPublicAddress(this.#config.webhookUrl ?? this.#config.dashboardUrl);
    this.#pollAt = Date.now() + (hasWebhooks ? POLL_WITH_WEBHOOKS_MS : POLL_WITHOUT_WEBHOOKS_MS);

    const missing = new Map<string, Delivery>();
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const { deliveries, next } = await client.listDeliveries(cursor);
      const unknown = new Set(await unknownEvents(this.#db, [...new Set(deliveries.map((d) => d.guid))]));
      for (const d of deliveries) if (unknown.has(d.guid)) missing.set(d.guid, d);
      // Everything older than a known event is known too.
      if (unknown.size < new Set(deliveries.map((d) => d.guid)).size || !next) break;
      cursor = next;
    }
    for (const { id, guid, event } of [...missing.values()].reverse()) {
      await recordEvent(this.#db, this.#config.githubUrl, guid, readEvent(event, await client.deliveryPayload(id)));
    }
    await pruneEvents(this.#db, new Date(Date.now() - KEEP_EVENTS_MS));
  }

  async #handle(client: GithubClient, event: GithubEvent): Promise<void> {
    if (event.kind === 'installation') {
      this.#checked.clear();
      await this.#link(client);
      return;
    }
    const projects = (await activeProjects(this.#db)).filter(isLinked).filter((p) => p.githubRepoId === event.repoId);
    for (const project of projects) {
      if (event.kind === 'branch') await this.#syncBranch(client, project, event.subject!);
      if (event.kind === 'pull') await this.#syncPull(client, project, Number(event.subject));
    }
  }

  async #syncBranch(client: GithubClient, project: LinkedProject, branch: string): Promise<void> {
    const head = await client.branchHead(project.githubInstallationId, this.#repo(project)!, branch);
    if (!head) return retireBranch(this.#db, project.id, branch);
    await deployCommit(this.#db, this.#config.masterKey, project.id, {
      branch,
      commitSha: head.sha,
      commitMessage: head.message,
    });
  }

  async #syncPull(client: GithubClient, project: LinkedProject, number: number): Promise<void> {
    const pull = await client.pull(project.githubInstallationId, this.#repo(project)!, number);
    const branch = pull.isFork ? pull.headLabel : pull.headBranch;
    const { title, author, isFork, isOpen } = pull;
    const record = { projectId: project.id, number, title, author, branch, isFork, isOpen };
    await savePull(this.#db, record);
    if (isOpen) {
      await deployCommit(this.#db, this.#config.masterKey, project.id, {
        branch,
        commitSha: pull.headSha,
        // A fork's deployment is listed before it is fetched, so it needs a title now.
        ...(isFork ? { forkPull: number, commitMessage: title } : {}),
      });
    } else if (!(await hasOtherOpenPull(this.#db, record))) {
      await retireBranch(this.#db, project.id, branch);
    }
  }

  async #report(client: GithubClient): Promise<void> {
    for (const { project, deployment, state } of await deploymentsToReport(this.#db)) {
      const repo = this.#repo(project);
      if (!repo || !isLinked(project)) continue;
      await this.#attempt(`reporting ${deployment.id}`, async () => {
        let id = deployment.githubDeploymentId;
        if (id === null) {
          // Nothing was announced, so there is nothing to take back.
          if (state === 'inactive') return saveReport(this.#db, deployment.id, { githubState: state });
          const production = deployment.target === 'production';
          id = await client.createDeployment(project.githubInstallationId, repo, {
            sha: deployment.commitSha!,
            environment: `${project.slug} ${deployment.target}`,
            production,
          });
          await saveReport(this.#db, deployment.id, { githubDeploymentId: id });
        }
        await client.setDeploymentState(project.githubInstallationId, repo, id, {
          state,
          logUrl: this.#detailsUrl(project, deployment),
          url: state === 'success' ? await this.#appUrl(project, deployment) : undefined,
          description: deployment.error?.split('\n')[0] ?? '',
        });
        await saveReport(this.#db, deployment.id, { githubState: state });
      });
    }
  }

  async #comment(client: GithubClient): Promise<void> {
    // When they are off, comments that exist are still kept right: GitHub sends no mail about a change.
    const create = await hasPullComments(this.#db, client.app.serverUrl);
    for (const { project, pull, deployment } of await pullsToComment(this.#db, create)) {
      const repo = this.#repo(project);
      if (!repo || !isLinked(project) || !deployment) continue;
      const body = renderComment({
        projectId: project.id,
        slug: project.slug,
        isOpen: pull.isOpen,
        previewUrl: publicUrl(this.#config.dashboardUrl, branchHost(project.slug, pull.branch, this.#config.domain)),
        dashboardUrl: this.#config.dashboardUrl,
        deployment,
      });
      if (body === pull.commentBody) continue;
      const { githubInstallationId: installation } = project;
      await this.#attempt(`commenting on ${project.slug} #${pull.number}`, async () => {
        // A crash after creating a comment but before saving its number must not lead to a second one.
        const marker = commentMarker(project.id);
        const known = pull.commentId ?? (await client.findComment(installation, repo, pull.number, marker));
        if (!known) {
          const id = await client.createComment(installation, repo, pull.number, body);
          return saveComment(this.#db, pull, id, body);
        }
        try {
          await client.updateComment(installation, repo, known, body);
          await saveComment(this.#db, pull, known, body);
        } catch (error) {
          if (!isGone(error)) throw error;
          // Someone deleted it. Leave it at that until there is news.
          await saveComment(this.#db, pull, null, body);
        }
      });
    }
  }

  #detailsUrl(project: Project, deployment: Deployment): string {
    return `${this.#config.dashboardUrl}/projects/${project.slug}/deployments/${deployment.id}`;
  }

  async #appUrl(project: Project, deployment: Deployment): Promise<string> {
    const { domain, dashboardUrl } = this.#config;
    const isLive = project.productionDeploymentId === deployment.id;
    return publicUrl(dashboardUrl, isLive ? await findLiveHost(this.#db, project, domain) : branchHost(project.slug, deployment.branch, domain));
  }
}
