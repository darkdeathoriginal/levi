import { isMoving, productionHost } from '@levi/core';
import { findDeployment, listDeployments, openPulls } from '@levi/db';
import Link from 'next/link';
import { ActionButton } from '../../../../components/action-button.tsx';
import { AutoRefresh } from '../../../../components/auto-refresh.tsx';
import { DeploymentActions } from '../../../../components/deployment-actions.tsx';
import { LiveBadge, StateBadge } from '../../../../components/state-badge.tsx';
import { duration, timeAgo } from '../../../../lib/format.ts';
import { loadProject } from '../../../../lib/load.ts';
import { server } from '../../../../lib/server.ts';
import { resumeAutoPromoteAction } from '../../../actions.ts';
import { DeployForm } from './deploy-form.tsx';

const SHOWN = 50;

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const project = await loadProject((await params).slug);
  const { db, domain, appUrl } = server();
  const deployments = await listDeployments(db, project.id, SHOWN);
  const live = project.productionDeploymentId ? await findDeployment(db, project.productionDeploymentId) : undefined;
  const host = productionHost(project.slug, domain);
  const pulls = new Map((await openPulls(db, project.id)).map((p) => [p.branch, p.number]));

  return (
    <div className="grid gap-6">
      <AutoRefresh active={project.requestedDeploymentId !== null || deployments.some((d) => isMoving(d.state))} />
      <section className="panel flex flex-wrap items-center justify-between gap-4 p-5" aria-label="Production">
        <div className="min-w-0">
          <p className="text-sm text-muted">Production</p>
          {live ? (
            <>
              <a href={appUrl(host)} target="_blank" rel="noreferrer" className="link text-lg font-medium break-all">
                {host}
              </a>
              <p className="mt-1 text-sm text-muted">
                <span className="font-mono">{live.commitSha?.slice(0, 7)}</span> {live.commitMessage}
              </p>
            </>
          ) : (
            <p className="text-lg font-medium">Nothing is live yet</p>
          )}
        </div>
        <DeployForm slug={project.slug} productionBranch={project.productionBranch} />
      </section>

      {project.requestError && (
        <div role="alert" className="panel border-bad/50 px-4 py-3 text-sm">
          <p className="font-medium text-bad">The last switch did not happen, so production is unchanged.</p>
          <p className="mt-1 whitespace-pre-wrap text-muted">{project.requestError}</p>
        </div>
      )}
      {!project.autoPromote && (
        <div className="panel flex flex-wrap items-center justify-between gap-3 border-copper/60 px-4 py-3 text-sm">
          <p>
            <span className="font-medium">New deployments do not go live by themselves,</span> because production was rolled back.
          </p>
          <ActionButton action={resumeAutoPromoteAction.bind(null, project.slug)}>Turn back on</ActionButton>
        </div>
      )}

      <section aria-labelledby="deployments">
        <h2 id="deployments" className="mb-3 text-lg font-semibold">
          Deployments
        </h2>
        {deployments.length === 0 && <p className="text-muted">Press Deploy to make the first one.</p>}
        <ul className="panel divide-y divide-dashed divide-line empty:hidden">
          {deployments.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
              <div className="w-32 shrink-0">
                <StateBadge state={d.state} />
              </div>
              <div className="min-w-0 flex-1 basis-56">
                <Link href={`/projects/${project.slug}/deployments/${d.id}`} className="font-medium hover:text-denim">
                  {d.commitMessage ?? `Deployment ${d.id}`}
                </Link>{' '}
                {d.id === project.productionDeploymentId && <LiveBadge />}
                <p className="truncate text-[13px] text-muted">
                  {d.branch}
                  {pulls.has(d.branch) && (
                    <>
                      {' '}
                      <a href={`${project.repoUrl.replace(/\.git$/, '')}/pull/${pulls.get(d.branch)}`} target="_blank" rel="noreferrer" className="link">
                        #{pulls.get(d.branch)}
                      </a>
                    </>
                  )}
                  {d.commitSha && <span className="font-mono"> {d.commitSha.slice(0, 7)}</span>} · {timeAgo(d.createdAt)}
                  {d.finishedAt && d.startedAt && ` · took ${duration(d.startedAt, d.finishedAt)}`}
                </p>
              </div>
              <DeploymentActions project={project} deployment={d} live={live} />
            </li>
          ))}
        </ul>
        {deployments.length === SHOWN && <p className="mt-2 text-sm text-muted">Showing the newest {SHOWN}.</p>}
      </section>
    </div>
  );
}
