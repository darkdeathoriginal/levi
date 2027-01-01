import { isMoving, liveHost, productionHost } from '@levi/core';
import { findDeployment, listDomains, rollbackTarget, searchDeployments } from '@levi/db';
import { ExternalLink, GitBranch } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { ActionButton } from '../../../../components/action-button.tsx';
import { AutoRefresh } from '../../../../components/auto-refresh.tsx';
import { DeploymentList } from '../../../../components/deployment-list.tsx';
import { Menu } from '../../../../components/menu.tsx';
import { PageHeader } from '../../../../components/page-header.tsx';
import { PausedNote } from '../../../../components/paused-note.tsx';
import { StateBadge } from '../../../../components/state-badge.tsx';
import { commitUrl, duration, repoName, timeAgo } from '../../../../lib/format.ts';
import { loadProject } from '../../../../lib/load.ts';
import { server } from '../../../../lib/server.ts';
import { promoteAction, resumeAutoPromoteAction } from '../../../actions.ts';
import { DeployMenu } from './deploy-menu.tsx';
import { Figures, FiguresLoading } from './figures.tsx';

const RECENT = 5;

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const project = await loadProject((await params).slug);
  const { slug } = project;
  const { db, domain, appUrl } = server();
  const [recent, waiting, live, domains] = await Promise.all([
    searchDeployments(db, { projectId: project.id }, RECENT),
    searchDeployments(db, { projectId: project.id, states: ['waiting'] }, 20),
    project.productionDeploymentId ? findDeployment(db, project.productionDeploymentId) : undefined,
    listDomains(db, [project.id]),
  ]);
  const previous = live && (await rollbackTarget(db, live));
  const host = liveHost(slug, domain, domains);
  const others = [...domains.filter((d) => d.connectedAt).map((d) => d.host), productionHost(slug, domain)].filter((h) => h !== host);
  const commit = live && commitUrl(project.repoUrl, live.commitSha);

  return (
    <>
      <AutoRefresh active={project.requestedDeploymentId !== null || recent.some((r) => isMoving(r.deployment.state))} />
      <PageHeader title={slug} note={project.githubRepoId === null || !project.autoPromote ? undefined : `Every push to ${project.productionBranch} goes live by itself.`}>
        {project.repoUrl.startsWith('http') && (
          <a href={project.repoUrl} target="_blank" rel="noreferrer" className="button hidden max-w-72 sm:inline-flex">
            <span className="truncate">{repoName(project.repoUrl)}</span>
          </a>
        )}
        {previous && (
          <Menu trigger="Roll back" width="w-80">
            <div className="grid gap-3 p-2">
              <p>
                Production goes back to <span className="font-mono text-[13px]">{previous.commitSha?.slice(0, 7)}</span> from{' '}
                {timeAgo(previous.createdAt)}: {previous.commitMessage}
              </p>
              <p className="text-[13px] text-muted">
                It takes a few seconds, without a build. New deployments then stay off production until you turn that on again.
              </p>
              <ActionButton action={promoteAction.bind(null, slug, previous.id)} pending="Going live…">
                Roll back to this
              </ActionButton>
            </div>
          </Menu>
        )}
        <DeployMenu slug={slug} productionBranch={project.productionBranch} primary={!live} />
        {live && (
          <a href={appUrl(host)} target="_blank" rel="noreferrer" className="button button-primary">
            Visit
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
        )}
      </PageHeader>

      <div className="grid gap-5">
        {project.requestError && (
          <div role="alert" className="panel border-bad/50 px-4 py-3">
            <p className="font-medium text-bad">The last switch did not happen, so production is unchanged.</p>
            <p className="mt-1 whitespace-pre-wrap text-muted">{project.requestError}</p>
          </div>
        )}
        {!project.autoPromote && (
          <div className="panel flex flex-wrap items-center justify-between gap-3 border-wait/50 px-4 py-3">
            <p>
              <span className="font-medium">New deployments do not go live by themselves,</span> because production was rolled back.
            </p>
            <ActionButton action={resumeAutoPromoteAction.bind(null, slug)}>Turn back on</ActionButton>
          </div>
        )}
        {waiting.length > 0 && (
          <div className="panel flex flex-wrap items-center justify-between gap-3 border-wait/50 px-4 py-3">
            <p>
              <span className="font-medium">
                {waiting.length === 1 ? 'A deployment from a fork needs' : `${waiting.length} deployments from forks need`} your approval
              </span>{' '}
              before it is built.
            </p>
            <Link
              href={waiting.length === 1 ? `/projects/${slug}/deployments/${waiting[0]!.deployment.id}` : `/projects/${slug}/deployments?state=waiting`}
              className="button"
            >
              Review
            </Link>
          </div>
        )}

        <section aria-label="Production" className="panel p-5">
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="text-base font-semibold">Production</h2>
            {live && (
              <Link href={`/projects/${slug}/deployments/${live.id}`} className="text-muted hover:text-ink">
                Build log
              </Link>
            )}
          </div>
          {live ? (
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-muted">Address</dt>
                <dd className="mt-0.5 truncate">
                  <a href={appUrl(host)} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                    {host}
                  </a>
                </dd>
                {others.map((other) => (
                  <dd key={other} className="truncate">
                    <a href={appUrl(other)} target="_blank" rel="noreferrer" className="text-muted hover:text-ink hover:underline">
                      {other}
                    </a>
                  </dd>
                ))}
              </div>
              <div>
                <dt className="text-muted">State</dt>
                <dd className="mt-0.5 flex flex-wrap items-center gap-x-2">
                  <StateBadge state={live.state} paused={live.pausedAt !== null} />
                  <span className="text-muted">
                    {timeAgo(live.createdAt)}
                    {live.startedAt && live.finishedAt && `, took ${duration(live.startedAt, live.finishedAt)}`}
                  </span>
                </dd>
              </div>
              {live.pausedAt && (
                <div className="sm:col-span-2">
                  <PausedNote slug={slug} deployment={live} />
                </div>
              )}
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-muted">Source</dt>
                <dd className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <GitBranch aria-hidden className="size-3.5 shrink-0 text-muted" />
                  <span>{live.branch}</span>
                  {commit ? (
                    <a href={commit} target="_blank" rel="noreferrer" className="font-mono text-[13px] text-muted hover:text-ink hover:underline">
                      {live.commitSha?.slice(0, 7)}
                    </a>
                  ) : (
                    <span className="font-mono text-[13px] text-muted">{live.commitSha?.slice(0, 7)}</span>
                  )}
                  <span className="min-w-0 [overflow-wrap:anywhere]">{live.commitMessage}</span>
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-muted">Nothing is live yet. The first successful deployment of {project.productionBranch} appears here.</p>
          )}
        </section>

        {live && (
          <Suspense fallback={<FiguresLoading />}>
            <Figures projectId={project.id} slug={slug} />
          </Suspense>
        )}

        <section aria-labelledby="recent">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 id="recent" className="text-base font-semibold">
              Recent deployments
            </h2>
            <Link href={`/projects/${slug}/deployments`} className="text-muted hover:text-ink">
              All deployments
            </Link>
          </div>
          {recent.length ? <DeploymentList rows={recent} /> : <p className="panel px-4 py-8 text-center text-muted">Press Deploy to make the first one.</p>}
        </section>
      </div>
    </>
  );
}
