import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { InputError } from './errors.ts';

/** Where the password form leads, at the preview's own address. The dashboard answers there. */
export const UNLOCK_PATH = '/_levi/unlock';
/** Where the proxy asks the dashboard whether someone may see a preview. */
export const PREVIEW_CHECK_PATH = '/api/previews/check';
export const PREVIEW_COOKIE = 'levi_preview';
export const UNLOCKED_SECONDS = 30 * 86_400;

const SHORTEST = 8;
const LONGEST = 200;

/** People paste it from a chat, and phones write some letters in another way. */
const tidy = (password: string) => password.normalize('NFC').trim();

const derive = (password: string, salt: Buffer): Promise<Buffer> =>
  new Promise((resolve, reject) => scrypt(tidy(password), salt, 32, (error, key) => (error ? reject(error) : resolve(key))));

/** What is stored instead of the password. It is different each time, also for the same password. */
export async function protectPassword(password: string): Promise<string> {
  const { length } = tidy(password);
  if (length < SHORTEST || length > LONGEST) throw new InputError(`The password must have ${SHORTEST} to ${LONGEST} characters`);
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`;
}

export async function isPassword(password: string, stored: string): Promise<boolean> {
  if (password.length > 2 * LONGEST) return false;
  const [salt, key] = stored.split('.').map((part) => Buffer.from(part, 'base64'));
  return timingSafeEqual(await derive(password, salt!), key!);
}

/** The name in a Host header, as the routes know it. */
export const plainHost = (host: string) => host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');

const sign = (masterKey: Buffer, host: string, stored: string, until: string) =>
  createHmac('sha256', masterKey).update(JSON.stringify(['preview', host, stored, until])).digest();

/** Opens one address, until the time is over or the password is replaced. */
export function previewPass(masterKey: Buffer, host: string, stored: string, now = Date.now()): string {
  const until = String(now + UNLOCKED_SECONDS * 1_000);
  return `${until}.${sign(masterKey, host, stored, until).toString('hex')}`;
}

/** Looks at every cookie of the name: another app under the same domain can add one of its own. */
export function hasPreviewPass(masterKey: Buffer, host: string, stored: string, cookies: string, now = Date.now()): boolean {
  return cookies.split(';').some((cookie) => {
    const [, until, signature] = new RegExp(`^\\s*${PREVIEW_COOKIE}=(\\d{1,15})\\.([0-9a-f]{64})\\s*$`).exec(cookie) ?? [];
    if (!until || !signature || Number(until) < now) return false;
    return timingSafeEqual(Buffer.from(signature, 'hex'), sign(masterKey, host, stored, until));
  });
}

/** Where to go after the password. Only ever a page at the same address. */
export function pathInside(value: string): string {
  const base = 'http://preview.invalid';
  if (!value.startsWith('/') || !URL.canParse(value, base)) return '/';
  const { origin, pathname, search } = new URL(value, base);
  // Two slashes at the beginning would lead to another server.
  return origin === base && !pathname.startsWith('//') ? pathname + search : '/';
}
