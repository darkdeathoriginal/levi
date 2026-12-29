import { describeSchedule, JOB_SECRET } from '@levi/core';
import type { Job, JobRun, Project } from '@levi/db';
import { ActionButton } from '../../../../../components/action-button.tsx';
import { duration, timeAgo } from '../../../../../lib/format.ts';
import { removeJobAction, runJobAction } from '../../../../actions.ts';
import { JobForm } from './forms.tsx';

type JobWithRuns = Job & { runs: JobRun[] };

/** Whether something is about to change by itself. */
export const isActive = ({ requestedAt, runs }: JobWithRuns) => requestedAt !== null || runs.some((r) => !r.finishedAt);

const Code = ({ children }: { children: string }) => <code className="font-mono text-[13px] break-all text-ink">{children}</code>;

const inZone = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone }).format(date);

function RunState({ run }: { run: JobRun }) {
  const [color, label] = !run.finishedAt ? ['bg-wait motion-safe:animate-pulse', 'Running…'] : run.error ? ['bg-bad', 'Failed'] : ['bg-good', 'Worked'];
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${color}`} />
      {label}
    </span>
  );
}

function JobItem({ slug, job }: { slug: string; job: JobWithRuns }) {
  const [last] = job.runs;
  const schedule = describeSchedule(job.schedule);
  return (
    <li className="ruled grid gap-2 p-5 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="min-w-0 flex-1 basis-48 font-mono break-all">{job.path}</span>
        {last && <RunState run={last} />}
        <ActionButton action={runJobAction.bind(null, slug, job.id)} pending="Starting…" label={`Run now: ${job.path}`}>
          Run now
        </ActionButton>
        <ActionButton action={removeJobAction.bind(null, slug, job.id)} className="text-sm text-bad hover:underline" label={`Remove ${job.path}`}>
          Remove
        </ActionButton>
      </div>
      <p className="text-muted">
        {schedule === job.schedule ? <Code>{schedule}</Code> : schedule} ({job.timeZone}){job.nextRunAt && `. Next: ${inZone(job.nextRunAt, job.timeZone)}`}
      </p>
      {last?.error && <p>It failed {timeAgo(last.startedAt)}: {last.error}.</p>}
      {last && (
        <details>
          <summary className="w-fit text-muted">Last runs</summary>
          <ul className="mt-2 grid gap-1">
            {job.runs.map((run) => (
              <li key={run.id} className="flex flex-wrap gap-x-4">
                <RunState run={run} />
                <span className="tabular-nums">{inZone(run.startedAt, job.timeZone)}</span>
                <span className="text-muted">
                  {[run.finishedAt && duration(run.startedAt, run.finishedAt), run.isManual && 'by hand', run.error].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

export function Jobs({ project, jobs, hasSecret }: { project: Project; jobs: JobWithRuns[]; hasSecret: boolean }) {
  return (
    <section aria-labelledby="jobs">
      <h2 id="jobs" className="text-base font-semibold">Jobs</h2>
      <p className="mt-1 mb-3 text-sm text-muted">
        Levi opens an address of the live version at certain times, such as every night. The job has worked if the app answers with a status from 200 to 299.
      </p>
      <div className="panel">
        <JobForm slug={project.slug} />
        {jobs.length > 0 && <ul>{jobs.map((job) => <JobItem key={job.id} slug={project.slug} job={job} />)}</ul>}
      </div>
      {!hasSecret && (
        <p className="mt-3 text-sm text-muted">
          Others can open these addresses too. To keep them out, add a production variable <Code>{JOB_SECRET}</Code> and deploy. Levi then sends{' '}
          <Code>{`Authorization: Bearer <its value>`}</Code>, and the app can turn away everyone else.
        </p>
      )}
    </section>
  );
}
