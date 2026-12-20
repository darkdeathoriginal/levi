'use client';

export function SignOut() {
  async function signOut() {
    await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    // A full load, so nothing of the old session stays in memory.
    window.location.assign('/login');
  }
  return (
    <button type="button" className="text-sm text-muted hover:text-ink" onClick={signOut}>
      Sign out
    </button>
  );
}
