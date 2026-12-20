'use client';

import { useActionState } from 'react';
import { FormMessage } from '../../../../components/fields.tsx';
import { deployAction, type FormState } from '../../../actions.ts';

export function DeployForm({ slug, productionBranch }: { slug: string; productionBranch: string }) {
  const [state, submit, busy] = useActionState<FormState, FormData>(deployAction.bind(null, slug), {});
  return (
    <form action={submit} className="grid gap-2">
      <div className="flex items-end gap-2">
        <label className="text-sm">
          <span className="mb-1 block text-muted">Branch</span>
          <input
            className="input w-44 font-mono"
            name="branch"
            defaultValue={state.values?.branch ?? productionBranch}
            required
            spellCheck={false}
          />
        </label>
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Starting…' : 'Deploy'}
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
