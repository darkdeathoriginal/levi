import type { Metadata } from 'next';
import { type DeploymentSearch, Deployments } from '../../../components/deployments-page.tsx';
import { PageHeader } from '../../../components/page-header.tsx';
import { requireUser } from '../../../lib/session.ts';

export const metadata: Metadata = { title: 'Deployments' };

export default async function AllDeploymentsPage({ searchParams }: { searchParams: DeploymentSearch }) {
  await requireUser();
  return (
    <>
      <PageHeader title="Deployments" />
      <Deployments search={searchParams} />
    </>
  );
}
