export function timeAgo(date: Date): string {
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  for (const [size, unit] of [[86_400, 'day'], [3_600, 'hour'], [60, 'minute']] as const) {
    const count = Math.floor(seconds / size);
    if (count) return `${count} ${unit}${count > 1 ? 's' : ''} ago`;
  }
  return '';
}

export function duration(from: Date | null, to: Date | null): string | undefined {
  if (!from) return undefined;
  return timeSpan(Math.max(0, Math.round(((to ?? new Date()).getTime() - from.getTime()) / 1000)));
}

export const timeSpan = (seconds: number) => (seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`);

const webAddress = (repoUrl: string) => (repoUrl.startsWith('http') ? repoUrl.replace(/\.git$|\/$/g, '') : undefined);

export const commitUrl = (repoUrl: string, sha: string | null) => (sha && webAddress(repoUrl) ? `${webAddress(repoUrl)}/commit/${sha}` : undefined);
export const pullUrl = (repoUrl: string, number: number) => `${webAddress(repoUrl) ?? ''}/pull/${number}`;

/** "https://github.com/you/shop.git" becomes "you/shop". */
export const repoName = (url: string) => new URL(url).pathname.replace(/^\/+|\.git$/g, '');

export function fileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
  const [size, unit] = ([[1e9, 'GB'], [1e6, 'MB'], [1e3, 'kB']] as const).find(([s]) => bytes >= s)!;
  return `${(bytes / size).toFixed(bytes / size < 10 ? 1 : 0)} ${unit}`;
}
