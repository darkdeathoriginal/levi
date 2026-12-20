'use client';

import { useState, useTransition } from 'react';
import { Field } from '../../../components/fields.tsx';
import { startGithubAction } from '../../actions.ts';

export function ConnectForm() {
  const [organization, setOrganization] = useState('');
  const [error, setError] = useState<string>();
  const [busy, start] = useTransition();

  const connect = () =>
    start(async () => {
      const answer = await startGithubAction(organization);
      if ('error' in answer) return setError(answer.error);
      // GitHub takes the description of the app as a form that the browser sends.
      const form = document.createElement('form');
      form.method = 'post';
      form.action = answer.address;
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = 'manifest';
      input.value = answer.manifest;
      form.append(input);
      document.body.append(form);
      form.submit();
    });

  return (
    <div className="grid gap-4">
      <Field label="Organization (optional)" hint="Leave it empty to create the app in your own account.">
        <input
          className="input max-w-sm font-mono"
          value={organization}
          onChange={(e) => setOrganization(e.target.value)}
          spellCheck={false}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="button button-primary" disabled={busy} onClick={connect}>
          Connect GitHub
        </button>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      </div>
    </div>
  );
}
