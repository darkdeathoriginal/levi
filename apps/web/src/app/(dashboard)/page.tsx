import { isMoving, liveHost } from '@levi/core';
import { listDomains, listProjects } from '@levi/db';
import Link from 'next/link';
import { AutoRefresh } from '../../components/auto-refresh.tsx';
import { StateBadge } from '../../components/state-badge.tsx';
import { PageHeader } from '../../components/page-header.tsx';
import { repoName, timeAgo } from '../../lib/format.ts';
import { server } from '../../lib/server.ts';
import { requireUser } from '../../lib/session.ts';

export default async function ProjectsPage() {
  await requireUser();
  const { db, domain, appUrl } = server();
  const projects = await listProjects(db);
  const domains = await listDomains(db, projects.map((p) => p.project.id));
  const hostOf = (p: (typeof projects)[number]['project']) => liveHost(p.slug, domain, domains.filter((d) => d.projectId === p.id));
  return (
    <>
      <AutoRefresh active={projects.some((p) => p.latest && isMoving(p.latest.state))} />
      <PageHeader title="Projects">
        <Link href="/new" className="button button-primary">
          New project
        </Link>
      </PageHeader>
      {projects.length === 0 ? (
        <div className="panel px-6 py-12 text-center">
          <p className="font-medium">No projects yet</p>
          <p className="mt-1 text-muted">Levi is ready for his first mission. Add a Git repository with a React or Next.js app.</p>
        </div>
      ) : (
        <ul className="panel divide-y divide-line">
          {projects.map(({ project, latest }) => (
            <li
              key={project.id}
              className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 first:rounded-t-lg last:rounded-b-lg hover:bg-hover/50 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem] sm:gap-x-6"
            >
              <div className="min-w-0">
                <Link href={`/projects/${project.slug}`} className="block truncate font-semibold after:absolute after:inset-0">
                  {project.slug}
                </Link>
                <p className="truncate text-sm text-muted">{repoName(project.repoUrl)}</p>
              </div>
              {/* Below the name on a phone, and a column of its own where there is room. */}
              <p className="order-last col-span-2 min-w-0 text-muted sm:order-none sm:col-span-1">
                {project.productionDeploymentId ? (
                  <a href={appUrl(hostOf(project))} target="_blank" rel="noreferrer" className="relative block w-fit max-w-full truncate hover:text-ink hover:underline">
                    {hostOf(project)}
                  </a>
                ) : (
                  'Not live yet'
                )}
              </p>
              <div className="text-right sm:text-left">
                {latest && <StateBadge state={latest.state} paused={latest.pausedAt !== null} />}
                {latest && <p className="text-[13px] text-muted">{timeAgo(latest.createdAt)}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
