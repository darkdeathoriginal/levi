import type { MetricTotals } from '@levi/telemetry';
import Link from 'next/link';
import { server } from '../../../../lib/server.ts';

const DAY = 86_400;
const MB = 1024 * 1024;

function Figure({ name, value, unit, note }: { name: string; value: string | undefined; unit?: string; note: string }) {
  return (
    <div className="bg-panel p-4">
      <dt className="text-muted">{name}</dt>
      <dd className="mt-1 text-xl font-semibold">
        {value ?? '–'}
        {value !== undefined && unit && <span className="ml-1 text-sm font-normal text-muted">{unit}</span>}
      </dd>
      <dd className="mt-0.5 text-[13px] text-muted">{note}</dd>
    </div>
  );
}

const grid = 'grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-4';

/** How production has done in the last 24 hours. */
export async function Figures({ projectId, slug }: { projectId: string; slug: string }) {
  let totals: MetricTotals | undefined;
  try {
    totals = await server().metrics.totals({ project: projectId }, DAY);
  } catch (error) {
    // The page is useful without them.
    console.error('Reading figures failed:', error);
  }
  const { requests, errorPercent, p95, memory, memoryLimit } = totals ?? {};
  const round = (value: number | null | undefined) => (value == null ? undefined : value.toFixed(value % 1 && value < 10 ? 1 : 0));
  return (
    <section aria-label="Last 24 hours">
      <dl className={grid}>
        <Figure name="Requests" value={requests?.toLocaleString('en')} note="Last 24 hours" />
        <Figure name="Server errors" value={round(errorPercent)} unit="%" note="Of all requests" />
        <Figure name="Response time" value={p95 == null ? undefined : String(Math.round(p95 * 1000))} unit="ms" note="95% are faster" />
        <Figure name="Memory" value={memory == null ? undefined : String(Math.round(memory / MB))} unit="MB" note={memoryLimit ? `Now, of ${Math.round(memoryLimit / MB)} MB` : 'Now'} />
      </dl>
      <p className="mt-2 text-right">
        <Link href={`/projects/${slug}/metrics`} className="text-muted hover:text-ink">
          All metrics
        </Link>
      </p>
    </section>
  );
}

export const FiguresLoading = () => <div role="status" aria-label="Loading figures" className="skeleton h-[106px]" />;
