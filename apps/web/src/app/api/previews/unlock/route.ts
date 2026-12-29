import { isPassword, pathInside, plainHost, PREVIEW_COOKIE, previewPass, UNLOCKED_SECONDS } from '@levi/core';
import { findProject } from '@levi/db';
import { passwordPage } from '../../../../lib/password-page.ts';
import { RateLimit } from '../../../../lib/rate-limit.ts';
import { server } from '../../../../lib/server.ts';

const MAX_BYTES = 10_000;
// The second one is for someone who guesses from many addresses, or makes them up.
const perVisitor = new RateLimit(10, 60_000);
const perProject = new RateLimit(100, 60_000);

const goTo = (path: string, headers: Record<string, string> = {}) =>
  new Response(null, { status: 303, headers: { Location: path, 'Cache-Control': 'no-store', ...headers } });

/** Someone opened the address of the form by itself. */
export const GET = () => goTo('/');

/** The password form of a locked preview arrives here, as "/_levi/unlock" at the preview's own address. */
export async function POST(request: Request) {
  const { headers } = request;
  if (!(Number(headers.get('content-length') ?? NaN) <= MAX_BYTES)) return new Response(null, { status: 413 });
  const form = new URLSearchParams(await request.text());
  const next = pathInside(form.get('next') ?? '');
  const slug = form.get('project') ?? '';
  const { db, masterKey, dashboardUrl } = server();
  // The form names the project. Naming another one is no use: its password does not open this address.
  const stored = (await findProject(db, slug))?.previewPassword;
  if (!stored) return goTo(next);
  const address = headers.get('cf-connecting-ip') ?? headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  if (!perVisitor.allows(address) || !perProject.allows(slug)) {
    return passwordPage({ project: slug, next, problem: 'Too many attempts. Wait a minute, then try again.', status: 429 });
  }
  if (!(await isPassword(form.get('password') ?? '', stored))) {
    return passwordPage({ project: slug, next, problem: 'This password is wrong.' });
  }
  const pass = previewPass(masterKey, plainHost(headers.get('host') ?? ''), stored);
  const secure = dashboardUrl.startsWith('https:') ? '; Secure' : '';
  return goTo(next, { 'Set-Cookie': `${PREVIEW_COOKIE}=${pass}; Path=/; Max-Age=${UNLOCKED_SECONDS}; HttpOnly; SameSite=Lax${secure}` });
}
