import { earlier, type LogLine } from '@levi/telemetry';
import { setTimeout as sleep } from 'node:timers/promises';
import { logRequest } from '../../../../../../lib/log-request.ts';
import { server } from '../../../../../../lib/server.ts';

const POLL_MS = 1_000;
const KEEP_ALIVE_MS = 15_000;
const LIMIT = 1_000;
/** Lines of different containers arrive in slightly different order, so each look goes back a little. */
const OVERLAP_SECONDS = 10;

const keyOf = (line: LogLine) => `${line.time} ${line.deployment} ${line.message}`;

/** Streams new log lines as server-sent events. The page drops lines it already has. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const filter = await logRequest(request, params);
  if (filter instanceof Response) return filter;
  const { logs } = server();
  // Only ever moves forward, so a burst of any size is worked through page by page.
  let cursor = earlier(filter.after ?? new Date().toISOString(), OVERLAP_SECONDS);
  let sent = new Map<string, string>();
  const stopped = new AbortController();
  request.signal.addEventListener('abort', () => stopped.abort());
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      try {
        send('retry: 1000\n\n');
        let lastSent = Date.now();
        while (!stopped.signal.aborted) {
          const found = await logs.search({ ...filter, before: undefined, after: cursor }, LIMIT);
          const isFull = found.length === LIMIT;
          const fresh = found.filter((line) => !sent.has(keyOf(line)));
          if (fresh.length) {
            send(`data: ${JSON.stringify(fresh)}\n\n`);
            lastSent = Date.now();
          } else if (Date.now() - lastSent > KEEP_ALIVE_MS) {
            send(': still here\n\n');
            lastSent = Date.now();
          }
          for (const line of found) sent.set(keyOf(line), line.time);
          const last = found.at(-1)?.time;
          const next = last && (isFull ? last : earlier(last, OVERLAP_SECONDS));
          if (next && next > cursor) cursor = next;
          sent = new Map([...sent].filter(([, time]) => time > cursor));
          if (!isFull) await sleep(POLL_MS, undefined, { signal: stopped.signal });
        }
        controller.close();
      } catch (error) {
        if (stopped.signal.aborted) return;
        console.error('A live log broke:', error);
        controller.error(error);
      }
    },
    cancel: () => stopped.abort(),
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform' },
  });
}
