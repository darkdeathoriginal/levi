/** Stores a preference in this browser for a year. It is not a secret, and only this site sees it. */
export function remember(name: string, value: string): void {
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
}
