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
            <li key={project.id} className="relative flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 first:rounded-t-lg last:rounded-b-lg hover:bg-hover/50">
              <div className="min-w-0 flex-1 basis-60">
                <Link href={`/projects/${project.slug}`} className="font-semibold after:absolute after:inset-0">
                  {project.slug}
                </Link>
                <p className="truncate text-sm text-muted">{repoName(project.repoUrl)}</p>
              </div>
              {project.productionDeploymentId ? (
                <a href={appUrl(hostOf(project))} target="_blank" rel="noreferrer" className="relative text-muted hover:text-ink hover:underline">
                  {hostOf(project)}
                </a>
              ) : (
                <span className="text-sm text-muted">Not live yet</span>
              )}
              <div className="w-36 text-right">
                {latest && <StateBadge state={latest.state} />}
                {latest && <p className="text-[13px] text-muted">{timeAgo(latest.createdAt)}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
