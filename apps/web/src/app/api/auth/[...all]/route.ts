import { readBody } from '../../../../lib/read-body.ts';
import { server } from '../../../../lib/server.ts';

/** Strangers can send something here, and everything that belongs here is short. */
const MAX_BYTES = 100_000;

export const GET = async (request: Request) => (await server().auth()).handler(request);

export async function POST(request: Request) {
  const body = await readBody(request, MAX_BYTES);
  if (!body) return new Response('Too large', { status: 413 });
  const { url, method, headers, signal } = request;
  return (await server().auth()).handler(new Request(url, { method, headers, signal, body }));
}
