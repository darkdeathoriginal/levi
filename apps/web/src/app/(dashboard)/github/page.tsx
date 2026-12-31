import type { Metadata } from 'next';
import { hasPullComments, listProjects } from '@levi/db';
import { isPublicAddress } from '@levi/github';
import { ActionButton } from '../../../components/action-button.tsx';
import { PageHeader } from '../../../components/page-header.tsx';
import { timeAgo } from '../../../lib/format.ts';
import { server } from '../../../lib/server.ts';
import { requireUser } from '../../../lib/session.ts';
import { disconnectGithubAction, pullCommentsAction } from '../../actions.ts';
import { ConnectForm } from './connect-form.tsx';
import { RepoList } from './repo-list.tsx';

export const metadata: Metadata = { title: 'GitHub' };

const ERRORS: Record<string, string> = {
  state: 'That answer from GitHub did not belong to this browser, or it was too old. Start again.',
  failed: 'GitHub did not hand over the new app. Start again; the server log has the details.',
};

export default async function GithubPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireUser();
  const { error } = await searchParams;
  const { db, githubApp, githubUrl, dashboardUrl, webhookUrl } = server();
  const app = await githubApp();
  const comments = app && (await hasPullComments(db, githubUrl));
  const manage = app && `${githubUrl}/apps/${app.slug}/installations/new`;
  return (
    <>
      <PageHeader title="GitHub">
        {manage && (
          <a href={manage} className="button">
            Choose repositories
          </a>
        )}
      </PageHeader>
      <div className="grid gap-8">
        {error && (
          <p role="alert" className="text-bad">
            {ERRORS[error] ?? ERRORS.failed}
          </p>
        )}
        {app ? (
          <>
            <section className="panel p-5">
              <p className="flex items-center gap-2 font-medium">
                <span aria-hidden className="size-2 shrink-0 rounded-full bg-good" />
                <span className="min-w-0 [overflow-wrap:anywhere]">Connected as {app.slug}</span>
              </p>
              <p className="mt-1 text-muted">
                Pushes deploy by themselves, every branch gets a preview, and pull requests link to theirs.
                {!isPublicAddress(webhookUrl ?? dashboardUrl) && ' GitHub cannot reach this address, so Levi asks for news every ten seconds.'}
              </p>
            </section>
            <Repositories />
            <section aria-labelledby="comments">
              <h2 id="comments" className="mb-3 text-base font-semibold">
                Pull request comments
              </h2>
              <div className="panel flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-5">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-medium">{comments ? 'On' : 'Off'}</p>
                  <p className="mt-1 text-muted">
                    {comments
                      ? 'Each new pull request gets a comment with the address of its preview. GitHub sends a mail about it.'
                      : 'New pull requests get no comment, so GitHub sends no mail about one. They still show the deployment, with a button that opens the preview.'}
                  </p>
                </div>
                <ActionButton action={pullCommentsAction.bind(null, !comments)}>{comments ? 'Turn off comments' : 'Turn on comments'}</ActionButton>
              </div>
            </section>
            <details className="panel p-5">
              <summary className="font-medium">Disconnect</summary>
              <p className="my-3 text-muted">
                Levi forgets the app&apos;s keys. Deployed apps keep running, but pushes no longer deploy and private repositories can
                no longer be fetched. The app itself stays on GitHub until you delete it there.
              </p>
              <ActionButton action={disconnectGithubAction} className="button button-danger">
                Disconnect GitHub
              </ActionButton>
            </details>
          </>
        ) : (
          <section className="panel p-5">
            <p>Connect GitHub to deploy on every push, use private repositories, and get a preview for each pull request.</p>
            <p className="mt-2 mb-4 text-muted">
              This creates a GitHub App that belongs to you. It can read code, and write deployment states and pull request comments.
              GitHub shows you the details before anything is created.
            </p>
            <ConnectForm />
          </section>
        )}
      </div>
    </>
  );
}

async function Repositories() {
  const { db, githubClient } = server();
  const projects = await listProjects(db);
  let repos;
  try {
    repos = await (await githubClient())!.listRepos();
  } catch (error) {
    console.error('Listing repositories failed:', error);
    return (
      <p role="alert" className="text-bad">
        GitHub did not answer, so the repositories cannot be listed right now.
      </p>
    );
  }
  const rows = repos.map((r) => ({
    id: r.id,
    fullName: r.fullName,
    isPrivate: r.isPrivate,
    pushed: r.pushedAt && timeAgo(r.pushedAt),
    projects: projects.filter((p) => p.project.githubRepoId === r.id).map((p) => p.project.slug),
  }));
  return (
    <section aria-labelledby="repos">
      <h2 id="repos" className="mb-3 text-base font-semibold">
        Repositories Levi can use
      </h2>
      {rows.length ? <RepoList repos={rows} /> : <p className="text-muted">None yet. Choose them on GitHub.</p>}
    </section>
  );
}
