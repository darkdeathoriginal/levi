import { saveGithubApp } from '@levi/db';
import { redeemManifest } from '@levi/github';
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { isGithubState } from '../../../../lib/github-state.ts';
import { server } from '../../../../lib/server.ts';
import { requireUser } from '../../../../lib/session.ts';

/** GitHub sends people back here after they created the app. */
export async function GET(request: NextRequest) {
  const user = await requireUser();
  const { db, masterKey, githubApiUrl, githubUrl } = server();
  const code = request.nextUrl.searchParams.get('code');
  // Without this check, a link could connect Levi to an app that belongs to someone else.
  if (!code || !isGithubState(masterKey, user.id, request.nextUrl.searchParams.get('state') ?? '')) redirect('/github?error=state');
  try {
    await saveGithubApp(db, masterKey, await redeemManifest(githubApiUrl, githubUrl, code));
  } catch (error) {
    console.error('Connecting GitHub failed:', error);
    redirect('/github?error=failed');
  }
  redirect('/github');
}
