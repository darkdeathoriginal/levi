'use client';

import { useState } from 'react';

export function GithubButton() {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  async function signIn() {
    setState('busy');
    try {
      const response = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'github', callbackURL: '/', errorCallbackURL: '/login' }),
      });
      const { url } = (await response.json()) as { url?: string };
      if (!url) throw new Error('No address to go to');
      window.location.assign(url);
    } catch {
      setState('failed');
    }
  }
  return (
    <>
      <button type="button" className="button button-primary py-2" disabled={state === 'busy'} onClick={signIn}>
        Continue with GitHub
      </button>
      {state === 'failed' && <p role="alert" className="text-sm text-bad">GitHub sign-in could not start. Try again.</p>}
    </>
  );
}
