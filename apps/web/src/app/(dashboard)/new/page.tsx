import type { Metadata } from 'next';
import Link from 'next/link';
import { server } from '../../../lib/server.ts';
import { requireUser } from '../../../lib/session.ts';
import { NewProjectForm } from './form.tsx';

export const metadata: Metadata = { title: 'New project' };

export default async function NewProjectPage() {
  await requireUser();
  const client = await server().githubClient();
  // Only suggestions: without them the address can still be typed.
  const repos = await client?.listRepos().catch((error: unknown) => {
    console.error('Listing repositories failed:', error);
    return [];
  });
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-5 text-2xl font-semibold">New project</h1>
      <NewProjectForm
        repos={(repos ?? []).map((r) => r.url)}
        hint={
          client ? (
            'Pick one, or enter any public repository.'
          ) : (
            <>
              Any public repository. For private ones and deploys on push,{' '}
              <Link href="/github" className="link">
                connect GitHub
              </Link>
              .
            </>
          )
        }
      />
    </div>
  );
}
