import { listDeployments } from '@levi/db';
import { PageHeader } from '../../../../../components/page-header.tsx';
import { loadProject } from '../../../../../lib/load.ts';
import { server } from '../../../../../lib/server.ts';
import { LogExplorer } from './log-explorer.tsx';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ deployment?: string; search?: string; errors?: string }>;
}

export default async function LogsPage({ params, searchParams }: Props) {
  const project = await loadProject((await params).slug);
  const { deployment = '', search = '', errors } = await searchParams;
  const deployments = (await listDeployments(server().db, project.id, 50)).filter((d) => d.state === 'ready');
  return (
    <>
      <PageHeader title="Logs" />
      <LogExplorer
        slug={project.slug}
        start={{ deployment, search, errors: errors === '1' }}
        deployments={deployments.map((d) => ({
          id: d.id,
          name: `${d.id}${d.id === project.productionDeploymentId ? ' (live)' : ''} · ${d.branch} · ${d.commitMessage ?? ''}`.slice(0, 70),
        }))}
      />
    </>
  );
}
