import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Mark } from '../../components/mark.tsx';
import { server } from '../../lib/server.ts';
import { currentUser } from '../../lib/session.ts';
import { GithubButton } from './github-button.tsx';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await currentUser()) redirect('/');
  const { error } = await searchParams;
  const hasGithub = (await server().githubLogin()) !== undefined;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-5 px-4">
      <div>
        <Mark className="mb-4 size-12" />
        <h1 className="text-2xl font-semibold">Sign in to Levi</h1>
        <p className="mt-1 text-muted">Fast, precise and spotless, like the captain.</p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-bad">
          That did not work. The link may be used or expired, or your address may not have access.
        </p>
      )}
      {hasGithub && <GithubButton />}
      <div className="panel p-4 text-sm">
        <p>{hasGithub ? 'Or get a one-time link. On the server, run:' : 'Get a one-time link. On the server, run:'}</p>
        <code className="mt-2 block overflow-x-auto rounded bg-page px-3 py-2 font-mono text-[13px]">
          pnpm levi login you@example.com
        </code>
      </div>
    </main>
  );
}
