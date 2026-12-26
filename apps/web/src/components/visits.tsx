import { DIRECT, VISIT_RANGES, type VisitRange } from '@levi/core';
import type { Counted, VisitReport, VisitTotals } from '@levi/db';
import { timeSpan } from '../lib/format.ts';
import { Chart } from './chart.tsx';
import { show, Tile } from './metrics.tsx';

export const asVisitRange = (value: string | undefined): VisitRange => (value && Object.hasOwn(VISIT_RANGES, value) ? (value as VisitRange) : '7d');

const countries = new Intl.DisplayNames('en', { type: 'region', fallback: 'code' });
export const averageTime = (seconds: number) => timeSpan(Math.round(seconds));

export function VisitTiles({ totals: { visitors, views, seconds }, now }: { totals: VisitTotals; now: number }) {
  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Tile label="Visitors" value={show.requests(visitors)} />
      <Tile label="Page views" value={show.requests(views)} />
      <Tile label="Time per visitor" value={seconds === null ? null : averageTime(seconds)} />
      <Tile label="Here right now" value={show.requests(now)} />
    </dl>
  );
}

export function VisitChart({ report, range }: { report: VisitReport; range: VisitRange }) {
  const { each, seconds } = VISIT_RANGES[range];
  return (
    <Chart
      title={`Visitors per ${each}`}
      span={seconds}
      area
      series={[
        { name: 'Visitors', points: report.visitors },
        { name: 'Page views', points: report.views },
      ]}
    />
  );
}

/** Names with a bar behind each, so that the biggest stand out. */
function Ranking({ title, rows, name = (r) => r, views }: { title: string; rows: Counted[]; name?: (raw: string) => string; views?: boolean }) {
  const most = Math.max(1, ...rows.map((r) => r.visitors));
  return (
    <section className="panel min-w-0 p-4" aria-label={title}>
      <table className="w-full table-fixed tabular-nums">
        <thead>
          <tr className="text-[13px] text-muted">
            <th scope="col" className="pb-2 text-left text-sm font-medium text-ink">
              {title}
            </th>
            {views && (
              <th scope="col" className="w-20 pb-2 text-right font-normal">
                Views
              </th>
            )}
            <th scope="col" className="w-20 pb-2 text-right font-normal">
              Visitors
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <th scope="row" className="relative py-1.5 pr-3 pl-2 text-left font-normal">
                <span aria-hidden className="absolute inset-y-0.5 left-0 rounded bg-[var(--series-1)] opacity-15" style={{ width: `${(row.visitors / most) * 100}%` }} />
                <span className="relative block truncate" title={name(row.name)}>
                  {name(row.name)}
                </span>
              </th>
              {views && <td className="py-1.5 text-right text-muted">{show.requests(row.views)}</td>}
              <td className="py-1.5 text-right">{show.requests(row.visitors)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p className="py-3 text-muted">Nothing in this time</p>}
    </section>
  );
}

/** Pages are left out for all projects together, where the same path means something else in each. */
export function VisitRankings({ report, pages }: { report: VisitReport; pages?: boolean }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      {pages && <Ranking title="Pages" rows={report.pages} views />}
      <Ranking title="Came from" rows={report.sources} name={(s) => (s === DIRECT ? 'Direct or unknown' : s)} />
      <Ranking title="Countries" rows={report.countries} name={(code) => countries.of(code) ?? code} />
      <Ranking title="Devices" rows={report.devices} />
      <Ranking title="Browsers" rows={report.browsers} />
      <Ranking title="Systems" rows={report.systems} />
    </div>
  );
}

export const VisitNote = () => (
  <p className="text-[13px] text-muted">
    Counted without cookies and without storing IP addresses. That is why someone who comes back on another day (in UTC) counts as a new visitor. Known bots and
    previews are left out. Each point of the chart stands for the time just before it.
  </p>
);
