import { type MetricTotals, type ProjectMetrics, RANGES, type Range } from '@levi/telemetry';
import Link from 'next/link';
import { Chart } from './chart.tsx';

const MB = 1024 * 1024;
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

export const asRange = (value: string | undefined): Range => (value && Object.hasOwn(RANGES, value) ? (value as Range) : '1h');

/** The same way to write a figure everywhere, without its unit. */
export const show = {
  requests: (n: number) => (n < 10_000 ? n.toLocaleString('en') : compact.format(n)),
  percent: (n: number) => (n > 0 && n < 0.05 ? '<0.1' : String(Number(n.toFixed(1)))),
  milliseconds: (seconds: number) => String(Math.round(seconds * 1000)),
  megabytes: (bytes: number) => Math.round(bytes / MB).toLocaleString('en'),
};

interface RangeLinksProps {
  range: string;
  ranges?: Record<string, { label: string }>;
  link: (range: string) => string;
}

export function RangeLinks({ range, ranges = RANGES, link }: RangeLinksProps) {
  return (
    <nav aria-label="Time range" className="flex flex-wrap gap-1">
      {Object.entries(ranges).map(([key, { label }]) => (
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
  );
}

export function Tile({ label, value, unit }: { label: string; value: string | null; unit?: string }) {
  return (
    <div className="panel p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold">
        {value ?? 'No data'}
        {unit && value !== null && <span className="ml-1 text-base font-normal text-muted">{unit}</span>}
      </dd>
    </div>
  );
}

export function MetricTiles({ requests, errorPercent, p95, memory }: MetricTotals) {
  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Tile label="Requests" value={show.requests(requests)} />
      <Tile label="Server errors" value={errorPercent === null ? null : show.percent(errorPercent)} unit="%" />
      <Tile label="95% answered within" value={p95 === null ? null : show.milliseconds(p95)} unit="ms" />
      <Tile label="Memory now" value={memory === null ? null : show.megabytes(memory)} unit="MB" />
    </dl>
  );
}

/** `combined`: all projects together. Limits belong to one app, so they are left out then. */
export function MetricCharts({ data, range, combined }: { data: ProjectMetrics; range: Range; combined?: boolean }) {
  const span = RANGES[range].seconds;
  const { memoryLimit } = data.totals;
  return (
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
      <Chart title="Processor" unit="%" span={span} limit={combined ? undefined : { name: 'Limit', value: 100 }} series={[{ name: 'Use of one core', points: data.cpu }]} />
      <Chart
        title="Memory"
        unit="MB"
        span={span}
        limit={memoryLimit && !combined ? { name: 'Limit', value: Math.round(memoryLimit / MB) } : undefined}
        series={[{ name: 'In use', points: data.memory.map((p) => ({ ...p, value: p.value === null ? null : p.value / MB })) }]}
      />
    </div>
  );
}

export const MetricsUnavailable = () => (
  <p role="alert" className="panel p-5 text-bad">
    The metrics cannot be read right now. Your apps are not affected.
  </p>
);
