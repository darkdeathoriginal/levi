import { recordEvent } from '@levi/db';
import { isSignedBy, readEvent } from '@levi/github';
import { server } from '../../../../lib/server.ts';

/** GitHub sends at most 25 MB. */
const MAX_BYTES = 26_000_000;

/** GitHub reports changes here. The event is only noted down; the worker does the rest. */
export async function POST(request: Request) {
  const { db, githubApp, githubUrl } = server();
  const app = await githubApp();
  if (!app) return new Response('GitHub is not connected', { status: 404 });
  if (!(Number(request.headers.get('content-length')) <= MAX_BYTES)) return new Response('Too large', { status: 413 });
  const body = Buffer.from(await request.arrayBuffer());
  if (!isSignedBy(app.webhookSecret, body, request.headers.get('x-hub-signature-256'))) {
    return new Response('Wrong signature', { status: 401 });
  }
  const id = request.headers.get('x-github-delivery');
  const event = request.headers.get('x-github-event');
  if (!id || !event) return new Response('Missing headers', { status: 400 });
  let payload: unknown;
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch {
    return new Response('Not JSON', { status: 400 });
  }
  await recordEvent(db, githubUrl, id, readEvent(event, payload));
  return new Response(null, { status: 204 });
}
