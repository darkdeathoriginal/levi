import { branchHost, deploymentHost, isMoving, productionHost, wantedDeployments } from '@levi/core';
import { findDeployment, listDeployments, listDomains } from '@levi/db';
import { ExternalLink, GitBranch } from 'lucide-react';
import Link from 'next/link';
import { AutoRefresh } from '../../../../../../components/auto-refresh.tsx';
import { DeploymentButtons } from '../../../../../../components/deployment-actions.tsx';
import { LogViewer } from '../../../../../../components/log-viewer.tsx';
import { PageHeader } from '../../../../../../components/page-header.tsx';
import { PausedNote } from '../../../../../../components/paused-note.tsx';
import { LiveBadge, StateBadge } from '../../../../../../components/state-badge.tsx';
import { commitUrl, duration, pullUrl, timeAgo } from '../../../../../../lib/format.ts';
import { loadDeployment } from '../../../../../../lib/load.ts';
import { server } from '../../../../../../lib/server.ts';

export default async function DeploymentPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { project, deployment } = await loadDeployment(slug, id);
  const { db, domain, appUrl } = server();
  const live = project.productionDeploymentId ? await findDeployment(db, project.productionDeploymentId) : undefined;
  const isLive = live?.id === id;

  // Only deployments that should be running have an address that answers.
  const recent = await listDeployments(db, project.id, 200);
  const newest = wantedDeployments(recent, null, project.storage.length > 0).some((d) => d.id === id);
  const hosts = [
    ...(isLive ? [...(await listDomains(db, [project.id])).filter((d) => d.connectedAt).map((d) => d.host), productionHost(slug, domain)] : []),
    ...(newest ? [branchHost(slug, deployment.branch, domain)] : []),
    ...(isLive || newest ? [deploymentHost(slug, id, domain)] : []),
  ];

  const commit = commitUrl(project.repoUrl, deployment.commitSha);

  return (
    <div className="grid gap-5">
      <AutoRefresh active={project.requestedDeploymentId === id || isMoving(deployment.state)} />
      <div className="-mb-5">
        <PageHeader title={deployment.commitMessage ?? `Deployment ${id}`}>
          <DeploymentButtons project={project} deployment={deployment} live={live} />
          {hosts[0] && (
            <a href={appUrl(hosts[0])} target="_blank" rel="noreferrer" className="button button-primary">
              Visit
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          )}
        </PageHeader>
      </div>
      <section className="panel p-5" aria-label="Deployment">
        <dl className="grid grid-cols-2 gap-x-8 gap-y-4 lg:grid-cols-4">
          <div>
            <dt className="text-muted">State</dt>
            <dd className="mt-0.5 flex items-center gap-2">
              <StateBadge state={deployment.state} paused={deployment.pausedAt !== null} />
              {isLive && <LiveBadge />}
            </dd>
          </div>
          <div>
            <dt className="text-muted">For</dt>
            <dd className="mt-0.5">{deployment.target === 'production' ? 'Production' : 'Preview'}</dd>
          </div>
          <div>
            <dt className="text-muted">Started</dt>
            <dd className="mt-0.5">
              {timeAgo(deployment.createdAt)}
              {deployment.startedAt && <span className="text-muted">, {duration(deployment.startedAt, deployment.finishedAt)}</span>}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-muted">Source</dt>
            <dd className="mt-0.5 flex min-w-0 items-center gap-1.5">
              <GitBranch aria-hidden className="size-3.5 shrink-0 text-muted" />
              <span className="truncate">{deployment.branch}</span>
              {commit ? (
                <a href={commit} target="_blank" rel="noreferrer" className="font-mono text-[13px] text-muted hover:text-ink hover:underline">
                  {deployment.commitSha?.slice(0, 7)}
                </a>
              ) : (
                <span className="font-mono text-[13px] text-muted">{deployment.commitSha?.slice(0, 7)}</span>
              )}
            </dd>
          </div>
        </dl>
        {hosts.length > 0 && (
          <ul className="ruled mt-4 grid gap-1 pt-4">
            {hosts.map((host) => (
              <li key={host}>
                <a href={appUrl(host)} target="_blank" rel="noreferrer" className="link break-all">
                  {host}
                </a>
              </li>
            ))}
          </ul>
        )}
        {deployment.pausedAt && hosts.length > 0 && (
          <div className="ruled mt-4 pt-4 text-sm">
            <PausedNote slug={slug} deployment={deployment} />
          </div>
        )}
        {deployment.state === 'ready' && hosts.length === 0 && (
          <p className="ruled mt-4 pt-4 text-sm text-muted">
            {deployment.retiredAt
              ? 'This version is stopped, because its branch or pull request was closed.'
              : `This version is stopped, because a newer one of ${deployment.branch} is running.`}
          </p>
        )}
        {deployment.state === 'waiting' && (
          <div className="ruled mt-4 pt-4 text-sm">
            <p className="font-medium">This code comes from a fork, in pull request #{deployment.forkPull}.</p>
            <p className="mt-1 text-muted">
              Building it runs the code on your server and gives it this project&apos;s preview variables.{' '}
              <a
                href={`${pullUrl(project.repoUrl, deployment.forkPull ?? 0)}/files`}
                target="_blank"
                rel="noreferrer"
                className="link"
              >
                Read the changes
              </a>{' '}
              first. The approval is for commit <span className="font-mono">{deployment.commitSha?.slice(0, 7)}</span> only.
            </p>
          </div>
        )}
        {deployment.state === 'failed' && (
          <div role="alert" className="ruled mt-4 pt-4 text-sm">
            <p className="font-medium whitespace-pre-wrap text-bad [overflow-wrap:anywhere]">{deployment.error?.split('\n\n')[0]}</p>
            <p className="mt-1 text-muted">
              {live ? 'Production was not touched. The log below has the details.' : 'The log below has the details.'}
            </p>
          </div>
        )}
        {deployment.state === 'canceled' && <p className="ruled mt-4 pt-4 text-sm text-muted">{deployment.error}</p>}
      </section>
      {deployment.state !== 'waiting' && <LogViewer deploymentId={id} />}
      {deployment.state === 'ready' && (
        <p className="flex gap-5">
            <Link href={`/projects/${slug}/logs?deployment=${id}`} className="link">
              What this version printed
            </Link>
            <Link href={`/projects/${slug}/metrics?deployment=${id}`} className="link">
              Its metrics
            </Link>
        </p>
      )}
    </div>
  );
}
