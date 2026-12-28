import { afterEach, describe, expect, it, vi } from 'vitest';
import { Monitor } from '../monitor.ts';

const MINUTE = 60_000;
const TOKEN = '123:secret';

/** One check a minute. Each answer is a status, or undefined for none. Returns what was sent after each check. */
async function follow(answers: (number | undefined)[], telegram: (number | undefined)[] = []) {
  const stored = new Map<string, unknown>();
  let writes = 0;
  const storage = {
    get: async <T>(key: string) => structuredClone(stored.get(key)) as T | undefined,
    put: async (key: string, value: unknown) => void (writes++, stored.set(key, structuredClone(value))),
  };
  const settings = { LEVI_DASHBOARD_URL: 'https://levi.example.com', LEVI_TELEGRAM_TOKEN: TOKEN, LEVI_TELEGRAM_CHAT: '7' };
  const sent: string[] = [];
  const errors: string[] = [];
  const asked = new Set<string>();
  for (const [i, answer] of answers.entries()) {
    let text = '';
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const isTelegram = url.startsWith('https://api.telegram.org/');
      if (!isTelegram) asked.add(url);
      const status = isTelegram ? (i in telegram ? telegram[i] : 200) : answer;
      if (status === undefined) throw new TypeError(`fetch failed: ${url}`);
      if (isTelegram && status === 200) text = (JSON.parse(init.body as string) as { text: string }).text;
      return new Response(null, { status });
    });
    // A new object each time: Cloudflare forgets everything but the storage.
    await new Monitor({ storage }, settings).check(i * MINUTE).catch((error: Error) => errors.push(error.message));
    sent.push(/^Levi (is now also watched|cannot be reached|can be reached again after \d+ \w+)/.exec(text)?.[1] ?? text);
  }
  return { sent, errors, writes, asked: [...asked] };
}
const HELLO = 'is now also watched';
const DOWN = 'cannot be reached';

describe('watching Levi from outside', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says once that it is on, and then stays silent and writes nothing', async () => {
    const { sent, writes, asked } = await follow([200, 200, 200, 200]);
    expect(sent).toEqual([HELLO, '', '', '']);
    expect(writes).toBe(1);
    expect(asked).toEqual(['https://levi.example.com/login']);
  });

  it('warns once after three failures in a row, and says when it is over', async () => {
    const { sent } = await follow([200, 530, undefined, 502, 530, 530, 200, 200]);
    expect(sent).toEqual([HELLO, '', '', DOWN, '', '', 'can be reached again after 5 minutes', '']);
  });

  it('says nothing about short breaks', async () => {
    expect((await follow([200, 502, 502, 200, 502, 502, 200])).sent.slice(1).join('')).toBe('');
  });

  it('counts a missing page and a redirect as down: something else answers', async () => {
    expect((await follow([200, 404, 404, 404])).sent[3]).toBe(DOWN);
    expect((await follow([200, 302, 302, 302])).sent[3]).toBe(DOWN);
  });

  it('warns when Levi was never up', async () => {
    expect((await follow([530, 530, 530, 200])).sent).toEqual(['', '', DOWN, 'can be reached again after 3 minutes']);
  });

  it('tries again when Telegram does not take a message, and keeps the token out of errors', async () => {
    const { sent, errors } = await follow([200, 530, 530, 530, 530, 200, 200], [200, 200, 200, 500, 200, undefined, 200]);
    expect(sent).toEqual([HELLO, '', '', '', DOWN, '', 'can be reached again after 5 minutes']);
    expect(errors).toEqual(['Telegram did not take the message: status 500', 'Telegram cannot be reached']);
    expect(errors.join()).not.toContain(TOKEN);
  });
});
