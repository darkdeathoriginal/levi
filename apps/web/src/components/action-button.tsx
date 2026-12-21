'use client';

import { type ReactNode, useActionState } from 'react';
import type { FormState } from '../app/actions.ts';

interface Props {
  /** A server action with its arguments already bound. */
  action: () => Promise<FormState>;
  children: ReactNode;
  pending?: string;
  className?: string;
  label?: string;
  /** Takes the whole width, as in a menu. */
  wide?: boolean;
}

export function ActionButton({ action, children, pending, className = 'button', label, wide }: Props) {
  const [state, run, busy] = useActionState<FormState>(() => action(), {});
  return (
    <form action={run} className={wide ? 'block' : 'inline-flex flex-wrap items-center gap-2'}>
      <button type="submit" className={className} disabled={busy} aria-label={label}>
        {busy && pending ? pending : children}
      </button>
      {state.error && (
        <span role="alert" className={`text-sm text-bad ${wide ? 'block px-2 pb-1' : ''}`}>
          {state.error}
        </span>
      )}
    </form>
  );
}
