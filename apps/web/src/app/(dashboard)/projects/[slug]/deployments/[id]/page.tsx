import { branchHost, deploymentHost, isMoving, productionHost, wantedDeployments } from '@levi/core';
import { findDeployment, listDeployments } from '@levi/db';
import Link from 'next/link';
import { AutoRefresh } from '../../../../../../components/auto-refresh.tsx';
import { DeploymentActions } from '../../../../../../components/deployment-actions.tsx';
import { LogViewer } from '../../../../../../components/log-viewer.tsx';
import { LiveBadge, StateBadge } from '../../../../../../components/state-badge.tsx';
import { duration, timeAgo } from '../../../../../../lib/format.ts';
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
  const newest = wantedDeployments(recent, null).some((d) => d.id === id);
  const hosts = [
    ...(isLive ? [productionHost(slug, domain)] : []),
    ...(newest ? [branchHost(slug, deployment.branch, domain)] : []),
    ...(isLive || newest ? [deploymentHost(slug, id, domain)] : []),
  ];

  return (
    <div className="grid gap-5">
      <AutoRefresh active={project.requestedDeploymentId === id || isMoving(deployment.state)} />
      <section className="panel p-5" aria-label="Deployment">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-3">
              <StateBadge state={deployment.state} />
              {isLive && <LiveBadge />}
            </div>
            <h2 className="mt-1 text-lg font-semibold">{deployment.commitMessage ?? `Deployment ${id}`}</h2>
            <p className="text-sm text-muted">
              {deployment.branch}
              {deployment.commitSha && <span className="font-mono"> {deployment.commitSha.slice(0, 7)}</span>} ·{' '}
              {timeAgo(deployment.createdAt)}
              {deployment.startedAt && ` · ${duration(deployment.startedAt, deployment.finishedAt)}`}
            </p>
          </div>
          <DeploymentActions project={project} deployment={deployment} live={live} />
        </div>
        {hosts.length > 0 && (
          <ul className="seam mt-4 grid gap-1 pt-4 text-sm">
            {hosts.map((host) => (
              <li key={host}>
                <a href={appUrl(host)} target="_blank" rel="noreferrer" className="link break-all">
                  {host}
                </a>
              </li>
            ))}
          </ul>
        )}
        {deployment.state === 'ready' && hosts.length === 0 && (
          <p className="seam mt-4 pt-4 text-sm text-muted">
            {deployment.retiredAt
              ? 'This version is stopped, because its branch or pull request was closed.'
              : `This version is stopped, because a newer one of ${deployment.branch} is running.`}
          </p>
        )}
        {deployment.state === 'waiting' && (
          <div className="seam mt-4 pt-4 text-sm">
            <p className="font-medium">This code comes from a fork, in pull request #{deployment.forkPull}.</p>
            <p className="mt-1 text-muted">
              Building it runs the code on your server and gives it this project&apos;s preview variables.{' '}
              <a
                href={`${project.repoUrl.replace(/\.git$/, '')}/pull/${deployment.forkPull}/files`}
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
          <div role="alert" className="seam mt-4 pt-4 text-sm">
            <p className="font-medium whitespace-pre-wrap text-bad [overflow-wrap:anywhere]">{deployment.error?.split('\n\n')[0]}</p>
            <p className="mt-1 text-muted">
              {live ? 'Production was not touched. The log below has the details.' : 'The log below has the details.'}
            </p>
          </div>
        )}
        {deployment.state === 'canceled' && <p className="seam mt-4 pt-4 text-sm text-muted">{deployment.error}</p>}
      </section>
      {deployment.state !== 'waiting' && <LogViewer deploymentId={id} />}
      <p className="flex gap-5 text-sm">
        <Link href={`/projects/${slug}`} className="link">
          All deployments
        </Link>
        {deployment.state === 'ready' && (
          <>
            <Link href={`/projects/${slug}/logs?deployment=${id}`} className="link">
              What this version printed
            </Link>
            <Link href={`/projects/${slug}/metrics?deployment=${id}`} className="link">
              Its metrics
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
