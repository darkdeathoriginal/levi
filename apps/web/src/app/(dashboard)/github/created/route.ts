import { saveGithubApp } from '@levi/db';
import { redeemManifest } from '@levi/github';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { STATE_COOKIE } from '../../../../lib/github-state.ts';
import { server } from '../../../../lib/server.ts';
import { requireUser } from '../../../../lib/session.ts';

/** GitHub sends people back here after they created the app. */
export async function GET(request: NextRequest) {
  await requireUser();
  const jar = await cookies();
  const expected = jar.get(STATE_COOKIE)?.value;
  jar.delete(STATE_COOKIE);
  const code = request.nextUrl.searchParams.get('code');
  // Without this check, a link could connect Levi to an app that belongs to someone else.
  if (!code || !expected || request.nextUrl.searchParams.get('state') !== expected) redirect('/github?error=state');
  const { db, masterKey, githubApiUrl, githubUrl } = server();
  try {
    await saveGithubApp(db, masterKey, await redeemManifest(githubApiUrl, githubUrl, code));
  } catch (error) {
    console.error('Connecting GitHub failed:', error);
    redirect('/github?error=failed');
  }
  redirect('/github');
}
