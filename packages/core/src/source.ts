export function assertRepoUrl(value: string, allowFile = false): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('The repository must be a full URL, such as https://github.com/owner/repo');
  }
  if (url.protocol === 'file:' && allowFile) return;
  if (url.protocol !== 'https:') throw new Error('The repository URL must start with https://');
  if (url.username || url.password) throw new Error('Do not put credentials in the repository URL');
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
  if (bad) throw new Error(`Invalid branch name: ${JSON.stringify(branch)}`);
}

/** A folder inside the repository, normalised without a leading "./" or trailing "/". "" is the top. */
export function normalizeRootDir(value: string): string {
  const parts = value.replaceAll('\\', '/').split('/').filter((p) => p && p !== '.');
  if (value.startsWith('/') || parts.includes('..') || parts.some((p) => !/^[\w@.()[\]-]+$/.test(p))) {
    throw new Error(`Invalid root directory: ${JSON.stringify(value)}`);
  }
  return parts.join('/');
}
