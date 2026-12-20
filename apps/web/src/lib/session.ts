import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { server } from './server.ts';

/** The signed-in person, or null. Taking someone's access away also ends their sessions. */
export const currentUser = cache(async () => {
  const session = await (await server().auth()).api.getSession({ headers: await headers() });
  return session?.user ?? null;
});

/** Every page and every action calls this itself. A layout does not protect the pages inside it. */
export async function requireUser() {
  return (await currentUser()) ?? redirect('/login');
}
