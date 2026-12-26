import { VISIT_RANGES, VISIT_SCRIPT_PATH } from '@levi/core';
import { hasVisits, visitReport } from '@levi/db';
import { ActionButton } from '../../../../../components/action-button.tsx';
import { AutoRefresh } from '../../../../../components/auto-refresh.tsx';
import { CopyButton } from '../../../../../components/copy-button.tsx';
import { RangeLinks } from '../../../../../components/metrics.tsx';
import { PageHeader } from '../../../../../components/page-header.tsx';
import { asVisitRange, VisitChart, VisitNote, VisitRankings, VisitTiles } from '../../../../../components/visits.tsx';
import { loadProject } from '../../../../../lib/load.ts';
import { server } from '../../../../../lib/server.ts';
import { setAnalyticsAction } from '../../../../actions.ts';

interface Props {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ range?: string }>;
}

const LINE = `<script defer src="${VISIT_SCRIPT_PATH}"></script>`;
const Code = ({ children }: { children: string }) => <code className="font-mono text-[13px] break-all text-ink">{children}</code>;

function Steps() {
  return (
    <ol className="grid list-decimal gap-3 pl-5">
      <li>
        Add this line to the app&apos;s HTML:
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <pre className="min-w-0 overflow-x-auto rounded-md bg-hover px-3 py-2 font-mono text-[13px]" tabIndex={0}>
            {LINE}
          </pre>
          <CopyButton text={LINE} label="Copy the line" />
        </div>
        <ul className="mt-2 grid gap-1 text-muted">
          <li>
            Next.js: in <Code>app/layout.tsx</Code>, just before <Code>{'</body>'}</Code>.
          </li>
          <li>
            Vite, React and plain HTML: in <Code>index.html</Code>, just before <Code>{'</head>'}</Code>.
          </li>
        </ul>
      </li>
      <li>Deploy the app. Only its live version is counted, not previews.</li>
    </ol>
  );
}

export default async function AnalyticsPage({ params, searchParams }: Props) {
  const project = await loadProject((await params).slug);
  const range = asVisitRange((await searchParams).range);
  const { db } = server();
  const [report, any] = await Promise.all([visitReport(db, [project.id], range), hasVisits(db, project.id)]);
  const turn = (on: boolean) => setAnalyticsAction.bind(null, project.slug, on);
  const turnOff = (
    <ActionButton action={turn(false)} className="button button-danger">
      Turn off analytics
    </ActionButton>
  );

  return (
    <div className="grid gap-5">
      <div className="-mb-5">
        <PageHeader title="Analytics" />
      </div>
      {!project.analytics && (
        <section aria-labelledby="off" className="panel grid justify-items-start gap-3 p-5">
          <h2 id="off" className="text-base font-semibold">
            {any ? 'Visitors are no longer counted' : 'See who visits this app'}
          </h2>
          <p className="max-w-prose text-muted">
            {any
              ? 'The figures below stay until they are too old. The line in your app does nothing while this is off.'
              : 'How many people come, what they look at, and where they come from. Without cookies, and the figures stay on this server.'}
          </p>
          <ActionButton action={turn(true)} className="button button-primary">
            Turn on analytics
          </ActionButton>
        </section>
      )}
      {project.analytics && !any && (
        <section aria-labelledby="setup" className="panel grid gap-4 p-5">
          <h2 id="setup" className="text-base font-semibold">
            Two steps to go
          </h2>
          <Steps />
          <p role="status" className="flex items-center gap-2 text-muted">
            <span aria-hidden className="size-2 rounded-full bg-wait motion-safe:animate-pulse" />
            Waiting for the first visitor…
          </p>
        </section>
      )}
      {any && (
        <>
          <RangeLinks ranges={VISIT_RANGES} range={range} link={(r) => `?range=${r}`} />
          <VisitTiles totals={report.totals} now={report.now} />
          <VisitChart report={report} range={range} />
          <VisitRankings report={report} pages />
          <VisitNote />
        </>
      )}
      {project.analytics && (
        <>
          <AutoRefresh active every={any ? 30_000 : 4_000} />
          {any ? (
            <details className="panel p-4">
              <summary className="font-medium">Setup</summary>
              <div className="mt-4 grid justify-items-start gap-5">
                <Steps />
                {turnOff}
              </div>
            </details>
          ) : (
            turnOff
          )}
        </>
      )}
    </div>
  );
}
