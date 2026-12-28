import { setTimeout as sleep } from 'node:timers/promises';

const WAITS_MS = [10_000, 30_000];

/** Something could not be downloaded, and the same may work a moment later. */
export class NetworkProblem extends Error {}

/** What git, Docker, npm, pnpm, yarn, bun, apt and fetch say about it. A limit like "too many requests" is left out: it lasts longer. */
const SIGNS = [
  /\b(ECONNRESET|ECONNREFUSED|ECONNABORTED|ETIMEDOUT|ESOCKETTIMEDOUT|ERR_SOCKET_TIMEOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EPIPE)\b/,
  /could not resolve host|temporary failure (in name resolution|resolving)|failed to connect to|couldn't connect to server/i,
  /connection (was )?(reset|refused|timed out|closed abruptly)|no route to host|network is unreachable/i,
  /TLS (handshake timeout|connect error)|gnutls_handshake|SSL_ERROR_SYSCALL|unexpected eof while reading/i,
  /early EOF|the remote end hung up|unexpected disconnect while reading|: unexpected EOF(?! while)/i,
  /dial tcp|\bi\/o timeout|context deadline exceeded|failed to do request/i,
  /socket hang up|fetch failed|trouble with your network connection|ERR_PNPM_META_FETCH_FAIL/i,
  /\b(ConnectionRefused|ConnectionClosed|ConnectionReset|FailedToOpenSocket)\b/,
  /returned error: 5\d\d|npm (error|ERR!) (code E)?5\d\d\b|ERR_PNPM_FETCH_5\d\d|status( code)?:? 5\d\d|GitHub answered 5\d\d/i,
];

export const isNetworkProblem = (text: string): boolean => SIGNS.some((sign) => sign.test(text));

/** Repeats a task that ended with a NetworkProblem, up to two times. Any other error counts at once. */
export async function retryNetwork<T>(task: () => Promise<T>, signal: AbortSignal, log: (line: string) => void, waits = WAITS_MS): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof NetworkProblem)) throw error;
      const wait = waits[attempt];
      if (wait === undefined) throw new Error(`A download failed ${attempt + 1} times because of a network problem\n${error.message}`);
      log(`A download failed because of a network problem. ${error.message}`);
      log(`Trying again in ${Math.round(wait / 1000)} seconds (attempt ${attempt + 2} of ${waits.length + 1})`);
      await sleep(wait, undefined, { signal }).catch(() => undefined);
      signal.throwIfAborted();
    }
  }
}
