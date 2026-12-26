import { isBot, readAgent, readCountry, readPageView } from '@levi/core';
import { countedProject, savePageView, visitorKey } from '@levi/db';
import { createHmac } from 'node:crypto';
import { RateLimit } from '../../../../lib/rate-limit.ts';
import { server } from '../../../../lib/server.ts';

const MAX_BYTES = 4_000;
const REMEMBER_MS = 5_000;
// Anyone can send something here. This keeps one of them from filling the disk, or the figures of a project.
const perVisitor = new RateLimit(120, 60_000);
const perProject = new RateLimit(3_000, 60_000);
const perDay = new RateLimit(500_000, 86_400_000);

let today: { day: string; key: Promise<string> } | undefined;
const known = new Map<string, { until: number; project: Promise<string | undefined> }>();

function keyOfToday(): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  if (today?.day !== day) {
    const key = visitorKey(server().db, day);
    today = { day, key };
    key.catch(() => (today = undefined));
  }
  return today.key;
}

/** Remembered for a moment, because every page view asks. */
function projectAt(host: string): Promise<string | undefined> {
  const now = Date.now();
  let entry = known.get(host);
  if (!entry || entry.until < now) {
    if (known.size > 1_000) known.clear();
    const { db, domain } = server();
    entry = { until: now + REMEMBER_MS, project: countedProject(db, host, domain) };
    entry.project.catch(() => known.delete(host));
    known.set(host, entry);
  }
  return entry.project;
}

/** The script of an app reports page views here, as "/_levi/view" at the app's own address. */
export async function POST(request: Request) {
  const { headers } = request;
  if (!(Number(headers.get('content-length') ?? NaN) <= MAX_BYTES)) return new Response(null, { status: 413 });
  // Always the same answer, so it does not tell which projects count their visitors.
  const done = new Response(null, { status: 204 });
  const agent = headers.get('user-agent') ?? '';
  if (isBot(agent) || headers.get('sec-fetch-site') === 'cross-site') return done;
  // Cloudflare says who is behind the tunnel. Without it, Traefik does.
  const address = headers.get('cf-connecting-ip') ?? headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  if (!perVisitor.allows(address)) return new Response(null, { status: 429 });
  const host = (headers.get('host') ?? '').toLowerCase().replace(/:\d+$/, '');
  const view = readPageView(await request.text(), host);
  const projectId = view && (await projectAt(host));
  if (!projectId) return done;
  if (!perProject.allows(projectId) || !perDay.allows(projectId)) return new Response(null, { status: 429 });
  const visitor = createHmac('sha256', await keyOfToday())
    .update(JSON.stringify([projectId, address, agent]))
    .digest('hex')
    .slice(0, 16);
  await savePageView(server().db, { ...view, projectId, visitor, country: readCountry(headers.get('cf-ipcountry')), ...readAgent(agent) });
  return done;
}
