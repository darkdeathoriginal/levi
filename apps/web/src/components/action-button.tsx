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
}

export function ActionButton({ action, children, pending, className = 'button', label }: Props) {
  const [state, run, busy] = useActionState<FormState>(() => action(), {});
  return (
    <form action={run} className="inline-flex flex-wrap items-center gap-2">
      <button type="submit" className={className} disabled={busy} aria-label={label}>
        {busy && pending ? pending : children}
      </button>
      {state.error && (
        <span role="alert" className="text-sm text-bad">
          {state.error}
        </span>
      )}
    </form>
  );
}
