import type { EventSubject } from '@levi/db';
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Checks that a request really comes from GitHub. Compares in constant time. */
export function isSignedBy(secret: string, body: Buffer, signature: string | null): boolean {
  if (!signature) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Reduces an event to what has changed. Anything Levi does not act on becomes "other". */
export function readEvent(event: string, payload: unknown): EventSubject {
  const p = (payload ?? {}) as { ref?: unknown; number?: unknown; repository?: { id?: unknown } };
  const repoId = typeof p.repository?.id === 'number' ? p.repository.id : null;
  if (event === 'push' && repoId !== null && typeof p.ref === 'string' && p.ref.startsWith('refs/heads/')) {
    return { kind: 'branch', repoId, subject: p.ref.slice('refs/heads/'.length) };
  }
  if (event === 'pull_request' && repoId !== null && Number.isInteger(p.number)) {
    return { kind: 'pull', repoId, subject: String(p.number) };
  }
  if (event === 'installation' || event === 'installation_repositories') {
    return { kind: 'installation', repoId: null, subject: null };
  }
  return { kind: 'other', repoId, subject: null };
}
