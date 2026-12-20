import type { Metadata } from 'next';
import { isPublicAddress } from '@levi/github';
import { ActionButton } from '../../../components/action-button.tsx';
import { server } from '../../../lib/server.ts';
import { requireUser } from '../../../lib/session.ts';
import { disconnectGithubAction } from '../../actions.ts';
import { ConnectForm } from './connect-form.tsx';

export const metadata: Metadata = { title: 'GitHub' };

const ERRORS: Record<string, string> = {
  state: 'That answer from GitHub did not belong to this browser, or it was too old. Start again.',
  failed: 'GitHub did not hand over the new app. Start again; the server log has the details.',
};

export default async function GithubPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireUser();
  const { error } = await searchParams;
  const { githubApp, githubClient, githubUrl, dashboardUrl, webhookUrl } = server();
  const app = await githubApp();
  return (
    <div className="mx-auto grid max-w-2xl gap-5">
      <h1 className="text-2xl font-semibold">GitHub</h1>
      {error && (
        <p role="alert" className="text-sm text-bad">
          {ERRORS[error] ?? ERRORS.failed}
        </p>
      )}
      {app ? (
        <>
          <section className="panel p-5">
            <p className="font-medium">Connected as {app.slug}</p>
            <p className="mt-1 text-sm text-muted">
              Pushes deploy by themselves, every branch gets a preview, and pull requests show its address.{' '}
              {isPublicAddress(webhookUrl ?? dashboardUrl)
                ? ''
                : 'GitHub cannot reach this address, so Levi asks for news every ten seconds.'}
            </p>
            <a href={`${githubUrl}/apps/${app.slug}/installations/new`} className="button button-primary mt-4">
              Choose repositories on GitHub
            </a>
          </section>
          <Repositories load={async () => (await githubClient())!.listRepos()} />
          <details className="panel p-5">
            <summary className="text-sm font-medium">Disconnect</summary>
            <p className="my-3 text-sm text-muted">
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
          <p className="mt-2 mb-4 text-sm text-muted">
            This creates a GitHub App that belongs to you. It can read code, and write deployment states and pull request comments.
            GitHub shows you the details before anything is created.
          </p>
          <ConnectForm />
        </section>
      )}
    </div>
  );
}

async function Repositories({ load }: { load: () => Promise<{ id: number; fullName: string; isPrivate: boolean }[]> }) {
  let repos;
  try {
    repos = await load();
  } catch (error) {
    console.error('Listing repositories failed:', error);
    return (
      <p role="alert" className="text-sm text-bad">
        GitHub did not answer, so the repositories cannot be listed right now.
      </p>
    );
  }
  return (
    <section aria-labelledby="repos">
      <h2 id="repos" className="mb-3 text-lg font-semibold">
        Repositories Levi can use
      </h2>
      {repos.length === 0 && <p className="text-muted">None yet. Choose them on GitHub.</p>}
      <ul className="panel max-h-96 divide-y divide-dashed divide-line overflow-auto empty:hidden">
        {repos.map((r) => (
          <li key={r.id} className="flex justify-between px-4 py-2 text-sm">
            <span className="min-w-0 truncate">{r.fullName}</span>
            {r.isPrivate && <span className="text-muted">Private</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
