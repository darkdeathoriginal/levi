import { listProjects } from '@levi/db';
import type { ProjectShare } from '@levi/telemetry';
import { ArrowDown } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AutoRefresh } from '../../../components/auto-refresh.tsx';
import { asRange, MetricCharts, MetricsUnavailable, MetricTiles, RangeLinks, show } from '../../../components/metrics.tsx';
import { PageHeader } from '../../../components/page-header.tsx';
import { server } from '../../../lib/server.ts';
import { requireUser } from '../../../lib/session.ts';

export const metadata: Metadata = { title: 'Metrics' };

const COLUMNS = [
  { key: 'requests', name: 'Requests', text: show.requests },
  { key: 'errorPercent', name: 'Server errors', text: (n: number) => `${show.percent(n)}%` },
  { key: 'p95', name: '95% within', text: (n: number) => `${show.milliseconds(n)} ms` },
  { key: 'cpu', name: 'Processor', text: (n: number) => `${show.percent(n)}%` },
  { key: 'memory', name: 'Memory now', text: (n: number) => `${show.megabytes(n)} MB` },
] as const satisfies { key: keyof ProjectShare; name: string; text: (n: number) => string }[];

const NOTHING: ProjectShare = { requests: 0, errorPercent: null, p95: null, cpu: null, memory: null };

export default async function AllMetricsPage({ searchParams }: { searchParams: Promise<{ range?: string; sort?: string }> }) {
  await requireUser();
  const query = await searchParams;
  const range = asRange(query.range);
  const sort = COLUMNS.find((c) => c.key === query.sort)?.key ?? 'requests';
  const { db, metrics } = server();
  const [projects, data] = await Promise.all([
    listProjects(db),
    metrics.everything(range).catch((error: unknown) => {
      console.error('Reading metrics failed:', error);
      return undefined;
    }),
  ]);
  const rows = projects
    .map(({ project }) => ({ slug: project.slug, share: data?.projects.get(project.id) ?? NOTHING }))
    .sort((a, b) => (b.share[sort] ?? -1) - (a.share[sort] ?? -1) || (a.slug < b.slug ? -1 : 1));

  return (
    <div className="grid gap-5">
      <AutoRefresh active every={15_000} />
      <div className="-mb-5">
        <PageHeader title="Metrics" note="The live versions of all projects together. Previews are not counted." />
      </div>
      <RangeLinks range={range} link={(r) => `/metrics?${new URLSearchParams({ range: r, sort })}`} />
      {!data ? (
        <MetricsUnavailable />
      ) : (
        <>
          <MetricTiles {...data.totals} />
          <MetricCharts data={data} range={range} combined />
          {rows.length > 0 && (
            <section aria-labelledby="by-project" className="grid min-w-0 gap-3">
              <h2 id="by-project" className="text-base font-semibold">
                By project
              </h2>
              {/* Scrolls by itself on small screens, also with the keyboard. */}
              <div className="panel overflow-x-auto" tabIndex={0} role="group" aria-label="Figures of each project">
                <table className="w-full text-right tabular-nums">
                  <thead>
                    <tr>
                      <th scope="col" className="px-4 py-2 text-left font-medium text-muted">
                        Project
                      </th>
                      {COLUMNS.map(({ key, name }) => (
                        <th key={key} scope="col" aria-sort={key === sort ? 'descending' : undefined} className="px-4 py-2 font-medium whitespace-nowrap text-muted">
                          <Link href={`/metrics?${new URLSearchParams({ range, sort: key })}`} scroll={false} className="inline-flex items-center gap-1 hover:text-ink">
                            {key === sort && <ArrowDown aria-hidden className="size-3.5" />}
                            {name}
                          </Link>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ slug, share }) => (
                      <tr key={slug} className="border-t border-line hover:bg-hover/50">
                        <th scope="row" className="px-4 py-2 text-left font-medium whitespace-nowrap">
                          <Link href={`/projects/${slug}/metrics?range=${range}`} className="hover:underline">
                            {slug}
                          </Link>
                        </th>
                        {COLUMNS.map(({ key, text }) => (
                          <td key={key} className="px-4 py-2 whitespace-nowrap">
                            {share[key] === null ? <span className="text-muted">–</span> : text(share[key])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <p className="text-[13px] text-muted">
            Measured every 15 seconds. Processor is the use of one core: 200% means that the apps keep two cores busy. For each project it is the average of the whole time.
            Response times come from groups of similar requests, so they are close, not exact. Connections that stay open, like WebSockets, are left out of them.
          </p>
        </>
      )}
    </div>
  );
}
