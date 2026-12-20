import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { repoName } from '../../../../lib/format.ts';
import { loadProject } from '../../../../lib/load.ts';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).slug };
}

export default async function ProjectLayout({ params, children }: Props & { children: ReactNode }) {
  const project = await loadProject((await params).slug);
  const isWeb = project.repoUrl.startsWith('https:');
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{project.slug}</h1>
          {isWeb ? (
            <a href={project.repoUrl} target="_blank" rel="noreferrer" className="text-sm text-muted hover:text-ink">
              {repoName(project.repoUrl)}
            </a>
          ) : (
            <span className="text-sm text-muted">{repoName(project.repoUrl)}</span>
          )}
          {project.githubRepoId !== null && <span className="text-sm text-muted"> · deploys on every push</span>}
        </div>
        <nav className="flex flex-wrap gap-x-5 gap-y-1 text-sm font-medium" aria-label="Project">
          <Link href={`/projects/${project.slug}`} className="hover:text-denim">
            Deployments
          </Link>
          <Link href={`/projects/${project.slug}/logs`} className="hover:text-denim">
            Logs
          </Link>
          <Link href={`/projects/${project.slug}/metrics`} className="hover:text-denim">
            Metrics
          </Link>
          <Link href={`/projects/${project.slug}/settings`} className="hover:text-denim">
            Settings
          </Link>
        </nav>
      </div>
      {children}
    </>
  );
}
