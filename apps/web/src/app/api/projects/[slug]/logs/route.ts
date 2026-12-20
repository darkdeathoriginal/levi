import { logRequest } from '../../../../../lib/log-request.ts';
import { server } from '../../../../../lib/server.ts';

const PAGE = 200;

/** One page of log lines, ending before a point in time or now. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const filter = await logRequest(request, params);
  if (filter instanceof Response) return filter;
  try {
    const lines = await server().logs.search({ ...filter, after: undefined }, PAGE);
    return Response.json({ lines, more: lines.length === PAGE }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Searching logs failed:', error);
    return new Response('The log store does not answer', { status: 503 });
  }
}
