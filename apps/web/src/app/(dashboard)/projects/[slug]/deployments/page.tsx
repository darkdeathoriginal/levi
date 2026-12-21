import { type DeploymentSearch, Deployments } from '../../../../../components/deployments-page.tsx';
import { PageHeader } from '../../../../../components/page-header.tsx';
import { loadProject } from '../../../../../lib/load.ts';
import { DeployMenu } from '../deploy-menu.tsx';

export default async function DeploymentsPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: DeploymentSearch }) {
  const project = await loadProject((await params).slug);
  return (
    <>
      <PageHeader title="Deployments">
        <DeployMenu slug={project.slug} productionBranch={project.productionBranch} />
      </PageHeader>
      <Deployments project={project} search={searchParams} />
    </>
  );
}
