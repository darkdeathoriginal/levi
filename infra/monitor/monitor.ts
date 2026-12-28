// Watches Levi from outside the server, because a server that is down cannot send a message. It runs at Cloudflare as a
// Worker, once a minute. SERVER.md says how to set it up.
import { duration } from '../../packages/core/src/watch.ts';

const TIMEOUT_MS = 20_000;
/** Checks in a row that have to fail, so that a restart or an update of Levi is no reason for a message. */
const FAILURES = 3;

interface Settings {
  LEVI_DASHBOARD_URL?: string;
  LEVI_TELEGRAM_TOKEN?: string;
  LEVI_TELEGRAM_CHAT?: string;
  LEVI_TELEGRAM_API?: string;
}

interface Env extends Settings {
  STATE: { idFromName(name: string): unknown; get(id: unknown): { fetch(url: string): Promise<Response> } };
}

interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
}

interface State {
  /** What the last message said. */
  told?: 'up' | 'down';
  failures: number;
  since?: number;
}

/** What is wrong at an address, if anything. The sign-in page needs the tunnel, Traefik, the dashboard and the database. */
async function problemAt(url: string): Promise<string | undefined> {
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    await response.body?.cancel();
    return response.ok ? undefined : `it answers with status ${response.status}`;
  } catch {
    return 'it does not answer';
  }
}

/** Remembers what was seen before. There is one of these. */
export class Monitor {
  readonly #storage: Storage;
  readonly #settings: Settings;

  constructor({ storage }: { storage: Storage }, settings: Settings) {
    this.#storage = storage;
    this.#settings = settings;
  }

  async fetch(): Promise<Response> {
    await this.check(Date.now());
    return new Response();
  }

  async check(now: number): Promise<void> {
    const { LEVI_DASHBOARD_URL: dashboard } = this.#settings;
    if (!dashboard) throw new Error('LEVI_DASHBOARD_URL is not set yet');
    const old: State = (await this.#storage.get<State>('state')) ?? { failures: 0 };
    const problem = await problemAt(new URL('/login', dashboard).href);

    const state: State = problem ? { ...old, failures: old.failures + 1, since: old.since ?? now } : { told: old.told, failures: 0 };
    let message: string | undefined;
    if (problem && state.failures >= FAILURES && old.told !== 'down') {
      message = `Levi cannot be reached from outside: ${problem}. The server, its network or the tunnel may be down. ${dashboard}`;
      state.told = 'down';
    } else if (!problem && old.told === 'down') {
      message = `Levi can be reached again after ${duration(now - (old.since ?? now))}. ${dashboard}`;
      state.told = 'up';
    } else if (!problem && !old.told) {
      message = `Levi is now also watched from outside. You get a message here when ${dashboard} cannot be reached.`;
      state.told = 'up';
    }

    let failed: unknown;
    if (message) {
      try {
        await this.#send(message);
      } catch (error) {
        // The next check then tries again. A failure still counts from its beginning.
        failed = error;
        state.told = old.told;
        if (!problem) state.since = old.since;
      }
    }
    if (JSON.stringify(state) !== JSON.stringify(old)) await this.#storage.put('state', state);
    if (failed) throw failed;
  }

  async #send(text: string): Promise<void> {
    const { LEVI_TELEGRAM_API: api, LEVI_TELEGRAM_TOKEN: token, LEVI_TELEGRAM_CHAT: chat } = this.#settings;
    if (!token || !chat) throw new Error('LEVI_TELEGRAM_TOKEN and LEVI_TELEGRAM_CHAT are not set yet');
    let status: number;
    try {
      const response = await fetch(`${api || 'https://api.telegram.org'}/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text, link_preview_options: { is_disabled: true } }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel();
      if (response.ok) return;
      status = response.status;
    } catch {
      // The error of fetch could contain the address, and with it the token.
      throw new Error('Telegram cannot be reached');
    }
    throw new Error(`Telegram did not take the message: status ${status}`);
  }
}

export default {
  async scheduled(_event: unknown, { STATE }: Env): Promise<void> {
    await STATE.get(STATE.idFromName('levi')).fetch('https://monitor/');
  },
};
