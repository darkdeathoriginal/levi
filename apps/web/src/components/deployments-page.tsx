import { DEPLOYMENT_STATES, type DeploymentState, isMoving } from '@levi/core';
import { listBranches, type Project, searchDeployments } from '@levi/db';
import Link from 'next/link';
import { server } from '../lib/server.ts';
import { AutoRefresh } from './auto-refresh.tsx';
import { DeploymentFilters } from './deployment-filters.tsx';
import { DeploymentList } from './deployment-list.tsx';

const PAGE = 30;
export type DeploymentSearch = Promise<{ branch?: string; state?: string; target?: string; before?: string }>;

function statesOf(name: string): readonly DeploymentState[] | undefined {
  if (name === 'moving') return DEPLOYMENT_STATES.filter(isMoving);
  return DEPLOYMENT_STATES.filter((s) => s === name).slice(0, 1);
}

/** The list with its filters: for one project, or for all. */
export async function Deployments({ project, search }: { project?: Project; search: DeploymentSearch }) {
  const { branch = '', state = '', target = '', before = '' } = await search;
  const { db } = server();
  const filter = {
    projectId: project?.id,
    branch: branch || undefined,
    states: state ? statesOf(state) : undefined,
    target: target === 'production' || target === 'preview' ? (target as 'production' | 'preview') : undefined,
    before: /^\d{1,15}$/.test(before) ? Number(before) : undefined,
  };
  // One more than shown tells whether there are older ones.
  const [found, branches] = await Promise.all([searchDeployments(db, filter, PAGE + 1), project ? listBranches(db, project.id) : undefined]);
  const rows = found.slice(0, PAGE);
  const values = { branch, state, target };
  const isFiltered = Object.values(values).some(Boolean);
  const older = new URLSearchParams([...Object.entries(values).filter(([, v]) => v), ['before', String(rows.at(-1)?.deployment.number)]]);

  return (
    <>
      <AutoRefresh active={rows.some((r) => isMoving(r.deployment.state) || r.project.requestedDeploymentId === r.deployment.id)} />
      <DeploymentFilters values={values} branches={branches} />
      {rows.length ? (
        <DeploymentList rows={rows} withProject={!project} />
      ) : (
        <div className="panel px-6 py-12 text-center">
          <p className="font-medium">{isFiltered ? 'No deployment matches' : 'No deployments yet'}</p>
          <p className="mt-1 text-muted">{isFiltered ? 'Choose other filters, or clear them.' : 'Press Deploy, or push to the repository.'}</p>
        </div>
      )}
      {found.length > PAGE && (
        <p className="mt-3 text-center">
          <Link href={`?${older}`} className="button">
            Older deployments
          </Link>
        </p>
      )}
    </>
  );
}
