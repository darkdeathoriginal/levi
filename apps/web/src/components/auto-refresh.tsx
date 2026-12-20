'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Reloads the page's data while something is in progress. Does nothing in a hidden tab. */
export function AutoRefresh({ active, every = 2_000 }: { active: boolean; every?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      // Ask first: a refresh while the dashboard restarts would replace this page with an error page.
      const answer = await fetch('/icon.svg', { method: 'HEAD', cache: 'no-store' }).catch(() => undefined);
      if (answer?.ok) router.refresh();
    }, every);
    return () => clearInterval(timer);
  }, [active, every, router]);
  return null;
}
