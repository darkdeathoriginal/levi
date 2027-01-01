import { JOB_SECRET } from '@levi/core';
import { listDomains, listEnvVars, listJobs } from '@levi/db';
import { ActionButton } from '../../../../../components/action-button.tsx';
import { AutoRefresh } from '../../../../../components/auto-refresh.tsx';
import { PageHeader } from '../../../../../components/page-header.tsx';
import { timeAgo } from '../../../../../lib/format.ts';
import { loadProject } from '../../../../../lib/load.ts';
import { server } from '../../../../../lib/server.ts';
import { deleteEnvAction, openPreviewsAction } from '../../../../actions.ts';
import { Domains } from './domains.tsx';
import { DeleteForm, EnvForm, PauseForm, PreviewPasswordForm, SettingsForm } from './forms.tsx';
import { isActive, Jobs } from './jobs.tsx';

export default async function SettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const project = await loadProject((await params).slug);
  const { db } = server();
  const [variables, domains, jobs] = await Promise.all([listEnvVars(db, project.id), listDomains(db, [project.id]), listJobs(db, project.id)]);
  const groups = [
    { target: 'production', title: 'Production', note: `Used by deployments of ${project.productionBranch}.` },
    { target: 'preview', title: 'Preview', note: 'Used by deployments of every other branch.' },
  ] as const;
  return (
    <div className="grid gap-8">
      <div className="-mb-8">
        <PageHeader title="Settings" />
      </div>
      <AutoRefresh active={jobs.some(isActive) || domains.some((d) => !d.connectedAt || d.problem)} every={jobs.some(isActive) ? 2_000 : 4_000} />
      <Domains project={project} domains={domains} />
      <section aria-labelledby="previews">
        <h2 id="previews" className="text-base font-semibold">Preview password</h2>
        <p className="mt-1 mb-3 text-sm text-muted">
          Visitors enter it once for each preview address, and stay in for 30 days. The live version and its domains stay open to everyone.
        </p>
        <div className="panel">
          {project.previewPassword && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 pt-5 text-sm">
              <span className="inline-flex flex-1 items-center gap-2">
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-good" />
                Previews need a password
              </span>
              <ActionButton action={openPreviewsAction.bind(null, project.slug)} className="text-sm text-bad hover:underline" label="Turn off the preview password">
                Turn off
              </ActionButton>
            </div>
          )}
          <PreviewPasswordForm key={String(!!project.previewPassword)} slug={project.slug} locked={!!project.previewPassword} />
        </div>
      </section>
      <section aria-labelledby="pause">
        <h2 id="pause" className="text-base font-semibold">Pause when nobody uses it</h2>
        <p className="mt-1 mb-3 text-sm text-muted">
          After {server().pauseMinutes} minutes without visitors, a version stops and frees its memory. The next visitor starts it again and waits a few
          seconds. Do not pause a live version that works on its own, such as a bot or a timer, or that keeps something only in memory.
        </p>
        <div className="panel">
          <PauseForm slug={project.slug} pause={project.pause} />
        </div>
      </section>
      <section aria-labelledby="env">
        <h2 id="env" className="text-base font-semibold">Environment variables</h2>
        <p className="mt-1 mb-3 text-sm text-muted">
          Values are stored encrypted and never shown again. Changes need a new deployment, because names such as NEXT_PUBLIC_*
          are built into the app.
        </p>
        <div className="panel">
          <EnvForm slug={project.slug} />
          {groups.map(({ target, title, note }) => {
            const list = variables.filter((v) => v.target === target);
            return (
              <div key={target} className="ruled p-5">
                <h3 className="text-sm font-medium">
                  {title} <span className="font-normal text-muted">{note}</span>
                </h3>
                {list.length === 0 && <p className="mt-2 text-sm text-muted">None</p>}
                <ul className="mt-2 grid gap-1 empty:hidden">
                  {list.map((v) => (
                    <li key={v.name} className="flex items-center gap-3 text-sm">
                      <span className="min-w-0 flex-1 truncate font-mono">{v.name}</span>
                      <span className="text-[13px] text-muted">{timeAgo(v.updatedAt)}</span>
                      <ActionButton
                        action={deleteEnvAction.bind(null, project.slug, target, v.name)}
                        className="text-sm text-bad hover:underline"
                        label={`Remove ${v.name} from ${target}`}
                      >
                        Remove
                      </ActionButton>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
      <Jobs project={project} jobs={jobs} hasSecret={variables.some((v) => v.target === 'production' && v.name === JOB_SECRET)} />
      <section aria-labelledby="build">
        <h2 id="build" className="mb-3 text-base font-semibold">Build</h2>
        <SettingsForm
          slug={project.slug}
          values={{
            branch: project.productionBranch,
            rootDir: project.rootDir,
            installCommand: project.installCommand,
            buildCommand: project.buildCommand,
            outputDir: project.outputDir,
            startCommand: project.startCommand,
            storage: project.storage.join(', '),
            nodeVersion: project.nodeVersion,
            healthPath: project.healthPath,
          }}
        />
      </section>
      <section aria-labelledby="delete">
        <h2 id="delete" className="mb-3 text-base font-semibold">Delete project</h2>
        <DeleteForm slug={project.slug} keepsData={project.storage.length > 0} />
      </section>
    </div>
  );
}
