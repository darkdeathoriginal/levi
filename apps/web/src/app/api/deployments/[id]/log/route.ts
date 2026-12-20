import { isFinished } from '@levi/core';
import { findDeployment, readLog } from '@levi/db';
import { setTimeout as sleep } from 'node:timers/promises';
import { server } from '../../../../../lib/server.ts';
import { currentUser } from '../../../../../lib/session.ts';

const POLL_MS = 500;
const KEEP_ALIVE_MS = 15_000;

/**
 * Streams a build log as server-sent events. Each event's id is its position in the log. Whoever
 * reconnects says which one came last, in the header or in "after", so nothing is lost or repeated.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response('Not signed in', { status: 401 });
  const { id } = await params;
  const { db } = server();
  if (!(await findDeployment(db, id))) return new Response('Not found', { status: 404 });

  const seen = request.headers.get('last-event-id') ?? new URL(request.url).searchParams.get('after') ?? '';
  let after = /^\d{1,15}$/.test(seen) ? Number(seen) : -1;
  const stopped = new AbortController();
  request.signal.addEventListener('abort', () => stopped.abort());
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      const sendNew = async () => {
        for (const chunk of await readLog(db, id, after)) {
          send(`id: ${chunk.seq}\ndata: ${JSON.stringify(chunk.text)}\n\n`);
          after = chunk.seq;
        }
      };
      try {
        send('retry: 1000\n\n');
        let lastSent = Date.now();
        let state: string | undefined;
        while (!stopped.signal.aborted) {
          const deployment = await findDeployment(db, id);
          if (!deployment) break;
          const before = after;
          await sendNew();
          if (deployment.state !== state) {
            state = deployment.state;
            send(`event: state\ndata: ${state}\n\n`);
            lastSent = Date.now();
          }
          if (isFinished(deployment.state)) {
            // The worker writes its last lines just after the state changes.
            await sleep(700);
            await sendNew();
            send('event: end\ndata:\n\n');
            break;
          }
          if (after !== before) lastSent = Date.now();
          else if (Date.now() - lastSent > KEEP_ALIVE_MS) {
            send(': still here\n\n');
            lastSent = Date.now();
          }
          await sleep(POLL_MS, undefined, { signal: stopped.signal });
        }
        controller.close();
      } catch (error) {
        if (stopped.signal.aborted) return;
        console.error(`The log stream of ${id} broke:`, error);
        controller.error(error);
      }
    },
    cancel: () => stopped.abort(),
  });

  return new Response(stream, {
    // "no-transform" keeps the stream from being compressed, which would hold lines back.
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform' },
  });
}
