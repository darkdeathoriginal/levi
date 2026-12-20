import { findProject } from '@levi/db';
import { isLogTime, type LogFilter } from '@levi/telemetry';
import { server } from './server.ts';
import { currentUser } from './session.ts';

/** Checks who is asking and for what. Gives a filter, or the answer to send instead. */
export async function logRequest(request: Request, params: Promise<{ slug: string }>): Promise<LogFilter | Response> {
  if (!(await currentUser())) return new Response('Not signed in', { status: 401 });
  const project = await findProject(server().db, (await params).slug);
  if (!project) return new Response('Not found', { status: 404 });
  const query = new URL(request.url).searchParams;
  const time = (name: string) => {
    const value = query.get(name);
    return value && isLogTime(value) ? value : undefined;
  };
  const deployment = query.get('deployment') ?? '';
  return {
    project: project.id,
    deployment: /^[a-z0-9]{8}$/.test(deployment) ? deployment : undefined,
    search: query.get('search')?.slice(0, 200) || undefined,
    errorsOnly: query.get('errors') === '1',
    before: time('before'),
    after: time('after'),
  };
}
