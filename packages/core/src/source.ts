import { InputError } from './errors.ts';

export interface RepoUrlOptions {
  /** Local folders, for tests. */
  allowFile?: boolean;
  /** The configured GitHub server, which may be a company's own and need not use https. */
  githubUrl?: string;
}

/** "owner" and "name" if the address is a repository on this GitHub server. */
export function githubRepo(repoUrl: string, githubUrl: string): { owner: string; name: string } | undefined {
  if (!URL.canParse(repoUrl)) return undefined;
  const url = new URL(repoUrl);
  if (url.origin !== new URL(githubUrl).origin) return undefined;
  const [, owner, name] = /^\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url.pathname) ?? [];
  return owner && name ? { owner, name } : undefined;
}

export function assertRepoUrl(value: string, { allowFile, githubUrl }: RepoUrlOptions = {}): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new InputError('The repository must be a full URL, such as https://github.com/owner/repo');
  }
  if (url.protocol === 'file:' && allowFile) return;
  if (url.protocol !== 'https:' && !(githubUrl && githubRepo(value, githubUrl))) throw new InputError('The repository URL must start with https://');
  if (url.username || url.password) throw new InputError('Do not put credentials in the repository URL');
}

/** Follows the rules of `git check-ref-format`, so a name can never act as a refspec or an option. */
export function assertBranch(branch: string): void {
  const bad =
    !branch ||
    branch.length > 244 ||
    // eslint-disable-next-line no-control-regex
    /[\x00-\x20\x7f~^:?*[\\]|\.\.|@\{|\/\/|\/\./.test(branch) ||
    /^[-/.]|[/.]$|\.lock(?:\/|$)/.test(branch) ||
    branch === '@';
  if (bad) throw new InputError(`Invalid branch name: ${JSON.stringify(branch)}`);
}

/**
 * The name Levi gives a fork's branch: "owner:branch", as GitHub shows it. Git does not allow ":" in a
 * branch name, so this can never be mistaken for a branch of the repository itself.
 */
export function assertForkBranch(label: string): void {
  if (!/^[\w.-]+:/.test(label)) throw new InputError(`Invalid fork branch: ${JSON.stringify(label)}`);
  assertBranch(label.slice(label.indexOf(':') + 1));
}

/** A folder inside the repository, normalised without a leading "./" or trailing "/". "" is the top. */
export function normalizeRootDir(value: string): string {
  const parts = value.replaceAll('\\', '/').split('/').filter((p) => p && p !== '.');
  if (value.startsWith('/') || parts.includes('..') || parts.some((p) => !/^[\w@.()[\]-]+$/.test(p))) {
    throw new InputError(`Not a folder inside the repository: ${JSON.stringify(value)}`);
  }
  return parts.join('/');
}
