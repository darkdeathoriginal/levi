import { listDeployments } from '@levi/db';
import type { ProjectMetrics } from '@levi/telemetry';
import { AutoRefresh } from '../../../../../components/auto-refresh.tsx';
import { asRange, MetricCharts, MetricsUnavailable, MetricTiles, RangeLinks } from '../../../../../components/metrics.tsx';
import { PageHeader } from '../../../../../components/page-header.tsx';
import { loadProject } from '../../../../../lib/load.ts';
import { server } from '../../../../../lib/server.ts';
import { DeploymentSelect } from './deployment-select.tsx';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ range?: string; deployment?: string }>;
}

export default async function MetricsPage({ params, searchParams }: Props) {
  const project = await loadProject((await params).slug);
  const query = await searchParams;
  const range = asRange(query.range);
  const deployment = /^[a-z0-9]{8}$/.test(query.deployment ?? '') ? query.deployment : undefined;
  const { db, metrics } = server();
  const deployments = (await listDeployments(db, project.id, 50)).filter((d) => d.state === 'ready');

  let data: ProjectMetrics | undefined;
  try {
    data = await metrics.project({ project: project.id, deployment }, range);
  } catch (error) {
    console.error('Reading metrics failed:', error);
  }

  return (
    <div className="grid gap-5">
      <AutoRefresh active every={15_000} />
      <div className="-mb-5">
        <PageHeader title="Metrics" />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
        <RangeLinks range={range} link={(r) => `?${new URLSearchParams({ range: r, ...(deployment ? { deployment } : {}) })}`} />
        <DeploymentSelect
          range={range}
          value={deployment ?? ''}
          deployments={deployments.map((d) => ({
            id: d.id,
            name: `${d.id}${d.id === project.productionDeploymentId ? ' (live)' : ''} · ${d.branch}`.slice(0, 60),
          }))}
        />
      </div>
      {!data ? (
        <MetricsUnavailable />
      ) : (
        <>
          <MetricTiles {...data.totals} />
          <MetricCharts data={data} range={range} />
          <p className="text-[13px] text-muted">
            Measured every 15 seconds. Response times come from groups of similar requests, so they are close, not exact. Connections that stay open, like WebSockets, are left out of them.
          </p>
        </>
      )}
    </div>
  );
}
