import { createHash, randomInt } from 'node:crypto';
import { InputError } from './errors.ts';

const MAX_LABEL = 63;
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function newDeploymentId(): string {
  return Array.from({ length: 8 }, () => ID_ALPHABET[randomInt(ID_ALPHABET.length)]).join('');
}

export function assertProjectSlug(slug: string): void {
  if (!/^[a-z](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(slug)) {
    throw new InputError('A project name must be 1-40 characters: lowercase letters, digits and dashes, starting with a letter');
  }
  if (slug === 'levi') throw new InputError('The name "levi" belongs to the dashboard');
  if (slug.includes('-git-')) throw new InputError('A project name cannot contain "-git-"; branch URLs use it');
}

export const shortHash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 6);

export const productionHost = (slug: string, domain: string) => `${slug}.${domain}`;
export const deploymentHost = (slug: string, id: string, domain: string) => `${slug}-${id}.${domain}`;

/**
 * A branch name only appears as is when nothing had to change. Otherwise a hash is added, so that
 * "feature/a" and "feature-a" get different addresses, as do two long names cut at the same place.
 */
export function branchHost(slug: string, branch: string, domain: string): string {
  const clean = branch.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const prefix = `${slug}-git-`;
  const room = MAX_LABEL - prefix.length;
  if (clean === branch && clean.length <= room) return `${prefix}${clean}.${domain}`;
  const head = clean.slice(0, room - 7).replace(/-+$/, '');
  return `${prefix}${head ? `${head}-` : ''}${shortHash(branch)}.${domain}`;
}

/** Full address of a hostname: the dashboard's protocol, and its port unless the apps have their own. */
export function publicUrl(dashboardUrl: string, host: string, appsPort?: string): string {
  const { protocol, port } = new URL(dashboardUrl);
  const own = appsPort || port;
  return `${protocol}//${host}${own ? `:${own}` : ''}`;
}

export const containerName = (deploymentId: string) => `levi-app-${deploymentId}`;
export const imageTag = (slug: string, deploymentId: string) => `levi/${slug}:${deploymentId}`;
