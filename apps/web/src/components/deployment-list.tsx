import { branchHost, liveHost, wantedDeployments } from '@levi/core';
import { type Deployment, listDeployments, listDomains, openPulls, type Project } from '@levi/db';
import { GitBranch } from 'lucide-react';
import Link from 'next/link';
import { duration, pullUrl, timeAgo } from '../lib/format.ts';
import { server } from '../lib/server.ts';
import { DeploymentMenu } from './deployment-actions.tsx';
import { LiveBadge, StateBadge } from './state-badge.tsx';

interface Props {
  rows: { deployment: Deployment; project: Project }[];
  /** Names the project on each line, for lists of more than one. */
  withProject?: boolean;
}

export async function DeploymentList({ rows, withProject }: Props) {
  const { db, domain, appUrl } = server();
  const projects = [...new Map(rows.map((r) => [r.project.id, r.project])).values()];
  const ids = projects.map((p) => p.id);
  const [pulls, domains, ...recent] = await Promise.all([openPulls(db, ids), listDomains(db, ids), ...projects.map((p) => listDeployments(db, p.id, 200))]);
  const pullOf = new Map(pulls.map((p) => [`${p.projectId} ${p.branch}`, p.number]));
  const known = new Map(projects.map((p, i) => [p.id, { live: recent[i]!.find((d) => d.id === p.productionDeploymentId), running: new Set(wantedDeployments(recent[i]!, null, p.storage.length > 0).map((d) => d.id)) }]));

  return (
    <ul className="panel divide-y divide-line">
      {rows.map(({ deployment: d, project }) => {
        const { live, running } = known.get(project.id)!;
        const isLive = d.id === project.productionDeploymentId;
        const pull = pullOf.get(`${project.id} ${d.branch}`);
        const host = isLive ? liveHost(project.slug, domain, domains.filter((c) => c.projectId === project.id)) : running.has(d.id) ? branchHost(project.slug, d.branch, domain) : undefined;
        return (
          <li key={d.id} className="relative flex items-start gap-3 px-4 py-3 first:rounded-t-lg last:rounded-b-lg hover:bg-hover/50 sm:items-center">
            <div className="grid min-w-0 flex-1 gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_9rem_8rem] sm:items-center">
              <div className="min-w-0">
                <p className="flex items-center gap-2">
                  <Link href={`/projects/${project.slug}/deployments/${d.id}`} className="truncate font-medium after:absolute after:inset-0">
                    {d.commitMessage ?? `Deployment ${d.id}`}
                  </Link>
                  {isLive && <LiveBadge />}
                </p>
                <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-muted">
                  {withProject && <span className="truncate font-medium text-ink">{project.slug}</span>}
                  <GitBranch aria-hidden className="size-3.5 shrink-0" />
                  <span className="min-w-9 truncate">{d.branch}</span>
                  {d.commitSha && <span className="shrink-0 font-mono text-[13px]">{d.commitSha.slice(0, 7)}</span>}
                  {pull !== undefined && (
                    <a href={pullUrl(project.repoUrl, pull)} target="_blank" rel="noreferrer" className="link relative shrink-0">
                      #{pull}
                    </a>
                  )}
                </p>
              </div>
              <p>
                <StateBadge state={d.state} paused={d.pausedAt !== null} />
                {d.finishedAt && d.startedAt && <span className="ml-2 text-muted sm:ml-4 sm:block">{duration(d.startedAt, d.finishedAt)}</span>}
              </p>
              <p className="text-muted">
                {d.target === 'production' ? 'Production' : 'Preview'}
                <span className="ml-2 sm:ml-0 sm:block">{timeAgo(d.createdAt)}</span>
              </p>
            </div>
            <span className="relative">
              <DeploymentMenu project={project} deployment={d} live={live} visitUrl={host && appUrl(host)} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
