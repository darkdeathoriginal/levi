import { VISIT_RANGES } from '@levi/core';
import { listProjects, visitReport } from '@levi/db';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AutoRefresh } from '../../../components/auto-refresh.tsx';
import { RangeLinks, show } from '../../../components/metrics.tsx';
import { PageHeader } from '../../../components/page-header.tsx';
import { asVisitRange, averageTime, VisitChart, VisitNote, VisitRankings, VisitTiles } from '../../../components/visits.tsx';
import { server } from '../../../lib/server.ts';
import { requireUser } from '../../../lib/session.ts';

export const metadata: Metadata = { title: 'Analytics' };

const NOBODY = { visitors: 0, views: 0, seconds: null, now: 0 };

export default async function AllAnalyticsPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  await requireUser();
  const range = asVisitRange((await searchParams).range);
  const { db } = server();
  const projects = (await listProjects(db)).map((p) => p.project);
  const report = await visitReport(db, projects.map((p) => p.id), range);
  const rows = projects
    .map(({ id, slug, analytics }) => ({ slug, analytics, figures: report.projects.get(id) ?? (analytics ? NOBODY : undefined) }))
    .sort((a, b) => (b.figures?.visitors ?? -1) - (a.figures?.visitors ?? -1) || (a.slug < b.slug ? -1 : 1));
  const counting = rows.some((r) => r.figures);

  return (
    <div className="grid gap-5">
      <AutoRefresh active={counting} every={30_000} />
      <div className="-mb-5">
        <PageHeader title="Analytics" note="The visitors of all projects together. Someone who visits two of them counts twice." />
      </div>
      {counting && (
        <>
          <RangeLinks ranges={VISIT_RANGES} range={range} link={(r) => `/analytics?range=${r}`} />
          <VisitTiles totals={report.totals} now={report.now} />
          <VisitChart report={report} range={range} />
        </>
      )}
      <section aria-labelledby="by-project" className="grid min-w-0 gap-3">
        <h2 id="by-project" className="text-base font-semibold">
          By project
        </h2>
        {rows.length === 0 ? (
          <p className="text-muted">There are no projects yet.</p>
        ) : (
          // Scrolls by itself on small screens, also with the keyboard.
          <div className="panel overflow-x-auto" tabIndex={0} role="group" aria-label="Visitors of each project">
            <table className="w-full text-right tabular-nums">
              <thead>
                <tr className="text-muted">
                  <th scope="col" className="px-4 py-2 text-left font-medium">
                    Project
                  </th>
                  {['Visitors', 'Page views', 'Time per visitor', 'Right now'].map((name) => (
                    <th key={name} scope="col" className="px-4 py-2 font-medium whitespace-nowrap">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ slug, analytics, figures }) => (
                  <tr key={slug} className="border-t border-line hover:bg-hover/50">
                    <th scope="row" className="px-4 py-2 text-left font-medium whitespace-nowrap">
                      <Link href={`/projects/${slug}/analytics?range=${range}`} className="hover:underline">
                        {slug}
                      </Link>
                      {!analytics && <span className="ml-2 font-normal text-muted">Off</span>}
                    </th>
                    {[
                      figures && show.requests(figures.visitors),
                      figures && show.requests(figures.views),
                      figures && figures.seconds !== null && averageTime(figures.seconds),
                      figures && show.requests(figures.now),
                    ].map((text, i) => (
                      <td key={i} className="px-4 py-2 whitespace-nowrap">
                        {text || <span className="text-muted">–</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {counting && (
        <>
          <VisitRankings report={report} />
          <VisitNote />
        </>
      )}
    </div>
  );
}
