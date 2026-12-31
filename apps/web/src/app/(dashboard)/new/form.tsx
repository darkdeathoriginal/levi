'use client';

import { type ReactNode, useActionState, useState } from 'react';
import { BuildFields, Field, FormMessage } from '../../../components/fields.tsx';
import { createProjectAction, type FormState } from '../../actions.ts';

/** "https://github.com/you/My.Shop.git" suggests "my-shop". */
const suggestName = (url: string) =>
  (url.replace(/\/+$/, '').split('/').pop() ?? '')
    .replace(/\.git$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-+$/g, '')
    .slice(0, 40);

export function NewProjectForm({ repos, chosen = '', hint }: { repos: string[]; chosen?: string; hint: ReactNode }) {
  const [state, submit, busy] = useActionState<FormState, FormData>(createProjectAction, {});
  const [url, setUrl] = useState(chosen);
  const [name, setName] = useState<string>();
  const values = state.values ?? {};
  return (
    <form action={submit} className="panel grid gap-5 p-5">
      <Field label="Git repository" hint={hint}>
        <input
          className="input font-mono"
          name="repoUrl"
          required
          autoFocus
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://github.com/you/shop"
          list="repos"
          spellCheck={false}
        />
        <datalist id="repos">
          {repos.map((repo) => (
            <option key={repo} value={repo} />
          ))}
        </datalist>
      </Field>
      <Field label="Name" hint="Part of the app's address. It cannot be changed later.">
        <input
          className="input font-mono"
          name="name"
          required
          maxLength={40}
          value={name ?? suggestName(url)}
          onChange={(e) => setName(e.target.value)}
          placeholder="shop"
          spellCheck={false}
        />
      </Field>
      <details className="ruled pt-4" key={state.values ? 'filled' : 'empty'} open={state.values !== undefined}>
        <summary className="text-sm font-medium">Build settings</summary>
        <div className="mt-4">
          <BuildFields values={values} />
        </div>
      </details>
      <details className="ruled pt-4">
        <summary className="text-sm font-medium">Environment variables</summary>
        <div className="mt-4">
          <Field label="Contents of a .env file" hint="Stored encrypted, for production and previews.">
            <textarea className="input font-mono" name="env" rows={5} defaultValue={values.env} placeholder="NAME=value" spellCheck={false} />
          </Field>
        </div>
      </details>
      <div className="ruled flex flex-wrap items-center gap-3 pt-4">
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Creating…' : 'Create and deploy'}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
