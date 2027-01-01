'use client';

import type { PauseChoice } from '@levi/core';
import { useActionState, useEffect, useState } from 'react';
import { BuildFields, Field, FormMessage } from '../../../../../components/fields.tsx';
import { addDomainAction, addJobAction, deleteProjectAction, type FormState, saveEnvAction, savePauseAction, savePreviewPasswordAction, updateProjectAction } from '../../../../actions.ts';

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

export function PauseForm({ slug, pause }: { slug: string; pause: PauseChoice }) {
  const [state, submit, busy] = useActionState<FormState, FormData>(savePauseAction.bind(null, slug), {});
  return (
    <form action={submit} className="grid gap-3 p-5">
      <Field label="Pause">
        <select key={pause} className="input max-w-sm" name="pause" defaultValue={pause}>
          <option value="previews">Previews only</option>
          <option value="all">Previews and the live version</option>
          <option value="never">Nothing</option>
        </select>
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

const EVERY = { '5': '5 minutes', '15': '15 minutes', '30': '30 minutes', hour: 'hour', day: 'day', week: 'week', cron: 'Cron expression' };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function JobFields({ values }: { values: Record<string, string> }) {
  const [every, setEvery] = useState(values.every ?? 'day');
  const [zones, setZones] = useState({ mine: values.timeZone ?? 'UTC', all: [values.timeZone ?? 'UTC'] });
  // Only the browser knows where someone is.
  useEffect(() => {
    const mine = values.timeZone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    setZones({ mine, all: [...new Set(['UTC', mine, ...Intl.supportedValuesOf('timeZone')])].sort() });
  }, [values.timeZone]);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Address in the app">
        <input className="input font-mono" name="path" defaultValue={values.path} placeholder="/api/cleanup" autoComplete="off" autoCapitalize="none" spellCheck={false} />
      </Field>
      <Field label="Every">
        <select className="input" name="every" defaultValue={every} onChange={(e) => setEvery(e.target.value)}>
          {Object.entries(EVERY).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </Field>
      {every === 'week' && (
        <Field label="Day">
          <select className="input" name="day" defaultValue={values.day ?? '1'}>
            {DAYS.map((name, i) => (
              <option key={name} value={(i + 1) % 7}>
                {name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {(every === 'day' || every === 'week') && (
        <Field label="Time">
          <input className="input" name="time" type="time" defaultValue={values.time ?? '03:00'} required />
        </Field>
      )}
      {every === 'cron' && (
        <Field label="Cron expression" hint="Minute, hour, day of the month, month, day of the week.">
          <input className="input font-mono" name="cron" defaultValue={values.cron} placeholder="0 3 * * 1-5" autoComplete="off" spellCheck={false} />
        </Field>
      )}
      <Field label="Time zone">
        <select key={`${zones.mine} ${zones.all.length}`} className="input" name="timeZone" defaultValue={zones.mine}>
          {zones.all.map((zone) => (
            <option key={zone}>{zone}</option>
          ))}
        </select>
      </Field>
    </div>
  );
}

export function JobForm({ slug }: { slug: string }) {
  const [state, submit, busy] = useActionState<FormState & { count: number }, FormData>(
    async (before, form) => ({ ...(await addJobAction(slug, before, form)), count: before.count + 1 }),
    { count: 0 },
  );
  return (
    <form action={submit} className="grid gap-4 p-5">
      {/* New fields after each answer: a list would otherwise not keep what was chosen. */}
      <JobFields key={state.count} values={state.values ?? {}} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Adding…' : 'Add job'}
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
