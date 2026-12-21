'use client';

import { useActionState } from 'react';
import { FormMessage } from '../../../../components/fields.tsx';
import { Menu } from '../../../../components/menu.tsx';
import { deployAction, type FormState } from '../../../actions.ts';

export function DeployMenu({ slug, productionBranch, primary }: { slug: string; productionBranch: string; primary?: boolean }) {
  const [state, submit, busy] = useActionState<FormState, FormData>(deployAction.bind(null, slug), {});
  return (
    <Menu trigger="Deploy" width="w-72" className={primary ? 'button button-primary' : 'button'}>
      <form action={submit} className="grid gap-3 p-2">
        <label>
          <span className="mb-1 block font-medium">Branch</span>
          <input
            data-autofocus
            className="input font-mono"
            name="branch"
            defaultValue={state.values?.branch ?? productionBranch}
            required
            spellCheck={false}
          />
          <span className="mt-1 block text-[13px] text-muted">
            Builds its newest commit. Only {productionBranch} goes live; other branches get a preview.
          </span>
        </label>
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Starting…' : 'Deploy now'}
        </button>
        <FormMessage state={state} />
      </form>
    </Menu>
  );
}
