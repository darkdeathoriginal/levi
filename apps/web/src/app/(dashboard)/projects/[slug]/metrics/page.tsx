import { listDeployments } from '@levi/db';
import { type ProjectMetrics, RANGES, type Range } from '@levi/telemetry';
import Link from 'next/link';
import { AutoRefresh } from '../../../../../components/auto-refresh.tsx';
import { Chart } from '../../../../../components/chart.tsx';
import { PageHeader } from '../../../../../components/page-header.tsx';
import { loadProject } from '../../../../../lib/load.ts';
import { server } from '../../../../../lib/server.ts';
import { DeploymentSelect } from './deployment-select.tsx';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ range?: string; deployment?: string }>;
}

const MB = 1024 * 1024;
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

function Tile({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="panel p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold">
        {value}
        {unit && value !== 'No data' && <span className="ml-1 text-base font-normal text-muted">{unit}</span>}
      </dd>
    </div>
  );
}

export default async function MetricsPage({ params, searchParams }: Props) {
  const project = await loadProject((await params).slug);
  const query = await searchParams;
  const range: Range = query.range && Object.hasOwn(RANGES, query.range) ? (query.range as Range) : '1h';
  const deployment = /^[a-z0-9]{8}$/.test(query.deployment ?? '') ? query.deployment : undefined;
  const { db, metrics } = server();
  const deployments = (await listDeployments(db, project.id, 50)).filter((d) => d.state === 'ready');

  let data: ProjectMetrics | undefined;
  try {
    data = await metrics.project({ project: project.id, deployment }, range);
  } catch (error) {
    console.error('Reading metrics failed:', error);
  }
  const link = (r: string) => `?${new URLSearchParams({ range: r, ...(deployment ? { deployment } : {}) })}`;
  const span = RANGES[range].seconds;

  return (
    <div className="grid gap-5">
      <AutoRefresh active every={15_000} />
      <div className="-mb-5">
        <PageHeader title="Metrics" />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
        <nav aria-label="Time range" className="flex flex-wrap gap-1">
          {Object.entries(RANGES).map(([key, { label }]) => (
            <Link
              key={key}
              href={link(key)}
              aria-current={key === range ? 'page' : undefined}
              className="rounded-md border border-transparent px-2.5 py-1 hover:border-line aria-[current]:border-line aria-[current]:bg-panel aria-[current]:font-medium"
            >
              {label}
            </Link>
          ))}
        </nav>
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
        <p role="alert" className="panel p-5 text-bad">
          The metrics cannot be read right now. Your apps are not affected.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Tile label="Requests" value={data.totals.requests < 10_000 ? data.totals.requests.toLocaleString('en') : compact.format(data.totals.requests)} />
            <Tile label="Server errors" value={data.totals.errorPercent === null ? 'No data' : data.totals.errorPercent.toFixed(data.totals.errorPercent % 1 ? 1 : 0)} unit="%" />
            <Tile label="95% answered within" value={data.totals.p95 === null ? 'No data' : String(Math.round(data.totals.p95 * 1000))} unit="ms" />
            <Tile label="Memory now" value={data.totals.memory === null ? 'No data' : String(Math.round(data.totals.memory / MB))} unit="MB" />
          </dl>
          <div className="grid gap-5 lg:grid-cols-2">
            <Chart title="Requests per minute" span={span} area series={[{ name: 'Requests', points: data.requests }]} />
            <Chart title="Server errors" unit="%" span={span} series={[{ name: 'Failed requests', points: data.errors }]} />
            <Chart
              title="Response time"
              unit="ms"
              span={span}
              series={[
                { name: 'Half within', points: data.p50.map((p) => ({ ...p, value: p.value === null ? null : p.value * 1000 })) },
                { name: '95% within', points: data.p95.map((p) => ({ ...p, value: p.value === null ? null : p.value * 1000 })) },
              ]}
            />
            <Chart title="Processor" unit="%" span={span} limit={{ name: 'Limit', value: 100 }} series={[{ name: 'Use of one core', points: data.cpu }]} />
            <Chart
              title="Memory"
              unit="MB"
              span={span}
              limit={data.totals.memoryLimit ? { name: 'Limit', value: Math.round(data.totals.memoryLimit / MB) } : undefined}
              series={[{ name: 'In use', points: data.memory.map((p) => ({ ...p, value: p.value === null ? null : p.value / MB })) }]}
            />
          </div>
          <p className="text-[13px] text-muted">
            Measured every 15 seconds. Response times come from groups of similar requests, so they are close, not exact.
          </p>
        </>
      )}
    </div>
  );
}
