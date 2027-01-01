import { plainPage } from '../../../lib/plain-page.ts';
import { server } from '../../../lib/server.ts';

/** The proxy gives up after 30 seconds. */
const WAIT_MS = 20_000;

/**
 * The proxy asks here before every request to a paused app. "Yes" means that it runs now, and the proxy then sends
 * the request to it, whatever it is. Any other answer goes to the visitor.
 */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get('deployment') ?? '';
  const signal = AbortSignal.timeout(WAIT_MS);
  let started = false;
  while (!signal.aborted) {
    try {
      started = await server().wakeApp(id, false, signal);
      if (started) return new Response(null, { status: 204 });
      break;
    } catch {
      // Too slow, or the worker is just being replaced.
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
  const slow = signal.aborted;
  const headers = { 'Retry-After': slow ? '5' : '60' };
  const title = slow ? 'This app is starting' : 'This app did not start';
  const text = slow ? 'It was paused, because nobody used it. This page opens by itself in a moment.' : 'Please try again in a minute.';
  // A program cannot do anything with a page.
  if (!request.headers.get('accept')?.includes('text/html')) {
    return new Response(`${title}\n`, { status: 503, headers: { ...headers, 'Cache-Control': 'no-store' } });
  }
  return plainPage({ title, body: `<h1>${title}</h1>\n<p>${text}</p>`, status: 503, headers: slow ? { ...headers, Refresh: '5' } : headers });
}
