import type { Config } from './config.ts';
import { setTimeout as sleep } from 'node:timers/promises';

const RETRY_MS = [5_000, 30_000, 120_000, 600_000];

/** Trying again does not help: the settings are wrong. */
class Refused extends Error {}

async function post(url: string, body: unknown): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (response.ok) return;
  const { description } = (await response.json().catch(() => ({}))) as { description?: string };
  const message = `status ${response.status}${description ? ` (${description})` : ''}`;
  throw response.status < 500 && response.status !== 429 ? new Refused(message) : new Error(message);
}

/** The places that messages go to. Their addresses contain secrets, so errors only have the name. */
export function channels({ alertUrl, telegram }: Config): { name: string; send: (text: string) => Promise<void> }[] {
  return [
    ...(alertUrl ? [{ name: 'the webhook', send: (text: string) => post(alertUrl, { text, content: text }) }] : []),
    ...(telegram
      ? [
          {
            name: 'Telegram',
            send: (text: string) =>
              post(`${telegram.api}/bot${telegram.token}/sendMessage`, { chat_id: telegram.chat, text, link_preview_options: { is_disabled: true } }),
          },
        ]
      : []),
  ];
}

/** Sends messages in the background, in their order. A place that cannot be reached holds nothing else up. */
export class Notifier {
  readonly #signal: AbortSignal;
  readonly #channels: { name: string; send: (text: string) => Promise<void>; queue: Promise<void> }[];

  constructor(config: Config, signal: AbortSignal) {
    this.#signal = signal;
    this.#channels = channels(config).map((c) => ({ ...c, queue: Promise.resolve() }));
  }

  send(message: string): void {
    console.warn(message);
    // Discord takes 2,000 characters at most.
    const text = message.slice(0, 1_900);
    for (const channel of this.#channels) channel.queue = channel.queue.then(() => this.#deliver(channel, text));
  }

  async #deliver({ name, send }: { name: string; send: (text: string) => Promise<void> }, text: string): Promise<void> {
    for (let attempt = 0; !this.#signal.aborted; attempt++) {
      try {
        return await send(text);
      } catch (error) {
        const wait = error instanceof Refused ? undefined : RETRY_MS[attempt];
        console.error(`An alert could not be sent to ${name}${wait ? '; trying again' : ''}:`, (error as Error).message);
        if (!wait) return;
        await sleep(wait, undefined, { signal: this.#signal }).catch(() => undefined);
      }
    }
  }
}
