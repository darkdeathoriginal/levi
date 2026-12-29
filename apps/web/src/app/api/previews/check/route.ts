import { hasPreviewPass, plainHost } from '@levi/core';
import { findProject } from '@levi/db';
import { passwordPage } from '../../../../lib/password-page.ts';
import { server } from '../../../../lib/server.ts';

/** The proxy asks here before every request to a locked preview. Any answer except "yes" goes to the visitor. */
export async function GET(request: Request) {
  const { headers } = request;
  const slug = new URL(request.url).searchParams.get('project') ?? '';
  const { db, masterKey } = server();
  const project = await findProject(db, slug);
  if (!project) return new Response('This preview no longer exists\n', { status: 404 });
  const open = new Response(null, { status: 204 });
  // It was just turned off, and the proxy hears about it in a moment.
  if (!project.previewPassword) return open;
  const host = plainHost(headers.get('x-forwarded-host') ?? '');
  if (hasPreviewPass(masterKey, host, project.previewPassword, headers.get('cookie') ?? '')) return open;
  const next = headers.get('x-forwarded-method') === 'GET' ? headers.get('x-forwarded-uri') : null;
  return passwordPage({ project: slug, next: next ?? '/' });
}
