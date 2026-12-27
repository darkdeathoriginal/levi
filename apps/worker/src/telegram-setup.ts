// Finds the chat between a Telegram bot and the person who sets it up. It reads the bot's token from the standard input,
// so that it is in no list of processes, and prints the number of the chat.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const WAIT_MS = 5 * 60_000;
const api = process.env.LEVI_TELEGRAM_API || 'https://api.telegram.org';
const token = readFileSync(0, 'utf8').trim();

interface Update {
  update_id: number;
  message?: { text?: string; chat: { id: number; type: string } };
}

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

async function call<T>(method: string, body: object = {}): Promise<T> {
  const response = await fetch(`${api}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(40_000),
  }).catch((error: Error) => stop(`Telegram cannot be reached: ${error.message}`));
  const answer = (await response.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
  if (response.status === 401 || response.status === 404) stop('Telegram does not know this token');
  if (response.status === 409) stop('Another program already uses this bot. Make a new one for Levi');
  if (!answer.ok) stop(`Telegram answered: ${answer.description ?? response.status}`);
  return answer.result!;
}

const { username } = await call<{ username: string }>('getMe');
// Anyone can write to a bot. Only someone who sees this terminal knows the code.
const code = randomBytes(8).toString('hex');
console.error(`\nOpen this link on a device with Telegram and press Start:\n\n  https://t.me/${username}?start=${code}\n\nWaiting for you...`);

let offset = 0;
for (const deadline = Date.now() + WAIT_MS; Date.now() < deadline; ) {
  for (const { update_id, message } of await call<Update[]>('getUpdates', { offset, timeout: 20, allowed_updates: ['message'] })) {
    offset = update_id + 1;
    if (message?.text !== `/start ${code}` || message.chat.type !== 'private') continue;
    await call('getUpdates', { offset, timeout: 0 }); // so that Telegram forgets the code
    console.log(message.chat.id);
    process.exit(0);
  }
}
stop('Nobody pressed Start within 5 minutes');
