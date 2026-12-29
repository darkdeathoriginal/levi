'use client';

import { useActionState } from 'react';
import { BuildFields, Field, FormMessage } from '../../../../../components/fields.tsx';
import { addDomainAction, deleteProjectAction, type FormState, saveEnvAction, savePreviewPasswordAction, updateProjectAction } from '../../../../actions.ts';

export function EnvForm({ slug }: { slug: string }) {
  const [state, submit, busy] = useActionState<FormState, FormData>(saveEnvAction.bind(null, slug), {});
  const values = state.values ?? {};
  const checked = (target: string) => (state.values ? values[target] === 'on' : true);
  return (
    <form action={submit} className="grid gap-4 p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name">
          <input className="input font-mono" name="name" defaultValue={values.name} placeholder="DATABASE_URL" autoComplete="off" spellCheck={false} />
        </Field>
        <Field label="Value">
          <textarea className="input font-mono" name="value" rows={1} defaultValue={values.value} autoComplete="off" spellCheck={false} />
        </Field>
      </div>
      <details>
        <summary className="text-sm text-muted">Or paste a .env file</summary>
        <textarea className="input mt-2 font-mono" name="file" rows={5} defaultValue={values.file} aria-label="Contents of a .env file" placeholder="NAME=value" spellCheck={false} />
      </details>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        {(['production', 'preview'] as const).map((target) => (
          <label key={target} className="flex items-center gap-1.5 capitalize">
            <input type="checkbox" name={target} defaultChecked={checked(target)} className="accent-ink" />
            {target}
          </label>
        ))}
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DomainForm({ slug }: { slug: string }) {
  const [state, submit, busy] = useActionState<FormState, FormData>(addDomainAction.bind(null, slug), {});
  return (
    <form action={submit} className="grid gap-3 p-5">
      <Field label="Domain">
        <input className="input max-w-sm font-mono" name="domain" defaultValue={state.values?.domain} placeholder="shop.example.com" autoComplete="off" autoCapitalize="none" spellCheck={false} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Adding…' : 'Add domain'}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function PreviewPasswordForm({ slug, locked }: { slug: string; locked: boolean }) {
  const [state, submit, busy] = useActionState<FormState, FormData>(savePreviewPasswordAction.bind(null, slug), {});
  return (
    <form action={submit} className="grid gap-3 p-5">
      <Field label={locked ? 'New password' : 'Password'} hint="At least 8 characters. Note it down: it is never shown again.">
        <input className="input max-w-sm font-mono" name="password" defaultValue={state.values?.password} autoComplete="off" autoCapitalize="none" spellCheck={false} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Saving…' : locked ? 'Change password' : 'Turn on'}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function SettingsForm({ slug, values }: { slug: string; values: Record<string, string | null> }) {
  const [state, submit, busy] = useActionState<FormState, FormData>(updateProjectAction.bind(null, slug), {});
  return (
    <form action={submit} className="panel grid gap-5 p-5">
      <BuildFields values={state.values ?? values} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DeleteForm({ slug, keepsData }: { slug: string; keepsData: boolean }) {
  const [state, submit, busy] = useActionState<FormState, FormData>(deleteProjectAction.bind(null, slug), {});
  return (
    <form action={submit} className="panel grid gap-4 border-bad/40 p-5">
      <p className="text-sm">
        This stops the app and removes its deployments, logs and variables for good. The Git repository is not touched.
        {keepsData && ' Its lasting folders stay on the server until someone deletes them there with "levi data".'}
      </p>
      <Field label={`Type ${slug} to confirm`}>
        <input className="input max-w-sm font-mono" name="confirm" autoComplete="off" spellCheck={false} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="button button-danger" disabled={busy}>
          {busy ? 'Deleting…' : 'Delete project'}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
