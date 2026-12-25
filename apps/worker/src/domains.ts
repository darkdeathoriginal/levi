import { DOMAIN_CHECK_HEADER, DOMAIN_CHECK_PATH, slugOfHost } from '@levi/core';
import { activeDomains, type Db, type Domain, saveDomainCheck, wakeWorker } from '@levi/db';
import http from 'node:http';
import https from 'node:https';
import type { TLSSocket } from 'node:tls';
import type { Config } from './config.ts';

const FIRST_RETRY_MS = 2_000;
const LAST_RETRY_MS = 60_000;
const CONNECTED_MS = 10 * 60_000;
const TIMEOUT_MS = 10_000;

type Answer = { status: number; token: string; trusted: boolean } | { error: string };

/** Asks for a name the way a visitor would, over the internet. */
function ask(url: URL): Promise<Answer> {
  return new Promise((resolve) => {
    // An untrusted certificate is reported below, and nothing secret is sent.
    const options = { agent: false, timeout: TIMEOUT_MS, rejectUnauthorized: false };
    const request = (url.protocol === 'https:' ? https : http).get(url, options, (response) => {
      const token = response.headers[DOMAIN_CHECK_HEADER.toLowerCase()];
      const trusted = url.protocol === 'http:' || (response.socket as TLSSocket).authorized;
      resolve({ status: response.statusCode!, token: String(token ?? ''), trusted });
      response.destroy();
    });
    request.on('timeout', () => request.destroy(Object.assign(new Error('No answer'), { code: 'ETIMEDOUT' })));
    request.on('error', (error: NodeJS.ErrnoException) => resolve({ error: error.code ?? error.message }));
  });
}

function explain(error: string): string {
  if (['ENOTFOUND', 'EAI_AGAIN', 'ENODATA'].includes(error)) return 'There is no DNS record for this name yet.';
  if (/SSL|TLS|EPROTO|CERT/.test(error)) return 'The server behind this name has no certificate for it.';
  return `The server behind this name does not answer (${error}).`;
}

/** Finds out whether custom domains lead to this server, and notes what is missing. */
export class DomainCheck {
  readonly #config: Config;
  readonly #db: Db;
  readonly #next = new Map<string, { at: number; failures: number }>();

  constructor(config: Config, db: Db) {
    this.#config = config;
    this.#db = db;
  }

  async step(): Promise<void> {
    const domains = await activeDomains(this.#db);
    const key = (d: Domain) => `${d.projectId} ${d.host}`;
    const known = new Set(domains.map(key));
    for (const k of this.#next.keys()) if (!known.has(k)) this.#next.delete(k);

    const due = domains.filter((d) => (this.#next.get(key(d))?.at ?? 0) <= Date.now());
    await Promise.all(
      due.map(async (domain) => {
        const { reached, problem } = await this.#check(domain.host);
        const failures = problem ? (this.#next.get(key(domain))?.failures ?? 0) + 1 : 0;
        const delay = problem ? Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), LAST_RETRY_MS) : CONNECTED_MS;
        this.#next.set(key(domain), { at: Date.now() + delay, failures });
        const connectedAt = domain.connectedAt ?? (reached ? new Date() : null);
        if (connectedAt === domain.connectedAt && problem === domain.problem) return;
        await saveDomainCheck(this.#db, domain, { connectedAt, problem });
        // From now on the routes ask for a certificate.
        if (connectedAt !== domain.connectedAt) await wakeWorker(this.#db);
      }),
    );
  }

  async #check(host: string): Promise<{ reached: boolean; problem: string | null }> {
    const { dashboardUrl, domainToken, entryPoint, domain } = this.#config;
    const url = new URL(DOMAIN_CHECK_PATH, dashboardUrl);
    url.hostname = host;
    const answer = await ask(url);
    if ('error' in answer) return { reached: false, problem: explain(answer.error) };
    if (answer.token !== domainToken) {
      return { reached: false, problem: `This name leads somewhere else, which answered with status ${answer.status}.` };
    }
    if (answer.trusted) return { reached: true, problem: null };
    const ours = entryPoint === 'websecure' && !slugOfHost(host, domain);
    return { reached: true, problem: ours ? 'Levi is getting a certificate for this name. This can take a few minutes.' : 'The certificate for this name is not valid.' };
  }
}
