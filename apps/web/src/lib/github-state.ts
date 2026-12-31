import { createHmac, timingSafeEqual } from 'node:crypto';

const VALID_MS = 60 * 60_000;

const sign = (masterKey: Buffer, userId: string, until: string) =>
  createHmac('sha256', masterKey).update(JSON.stringify(['github-state', userId, until])).digest('hex');

/**
 * Goes to GitHub and comes back, and proves that this person asked. Not a cookie: an app under the same domain could
 * plant one, and then connect Levi to a GitHub App of a stranger.
 */
export function githubState(masterKey: Buffer, userId: string, now = Date.now()): string {
  const until = String(now + VALID_MS);
  return `${until}.${sign(masterKey, userId, until)}`;
}

export function isGithubState(masterKey: Buffer, userId: string, state: string, now = Date.now()): boolean {
  const [, until, signature] = /^(\d{1,15})\.([0-9a-f]{64})$/.exec(state) ?? [];
  if (!until || !signature || Number(until) < now) return false;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(sign(masterKey, userId, until)));
}
