import type { ReactNode } from 'react';
import type { FormState } from '../app/actions.ts';

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-muted">{hint}</span>}
    </label>
  );
}

export function FormMessage({ state }: { state: FormState }) {
  if (state.error) return <p role="alert" className="text-sm text-bad">{state.error}</p>;
  if (state.saved) return <p role="status" className="text-sm text-good">{state.saved}</p>;
  return null;
}

/** The build settings, shared by the new project form and the settings page. */
export function BuildFields({ values }: { values: Record<string, string | null | undefined> }) {
  const input = (name: string, placeholder: string) => (
    <input className="input font-mono" name={name} defaultValue={values[name] ?? ''} placeholder={placeholder} spellCheck={false} />
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Production branch" hint="Deployments of this branch go live.">{input('branch', 'main')}</Field>
      <Field label="Root directory" hint="For an app in a subfolder.">{input('rootDir', 'apps/web')}</Field>
      <Field label="Install command">{input('installCommand', 'Chosen from the lockfile')}</Field>
      <Field label="Build command">{input('buildCommand', 'The "build" script')}</Field>
      <Field label="Output directory">{input('outputDir', 'Chosen from the framework')}</Field>
      <Field label="Start command" hint="For a Node server. Next.js and Vite apps need it only if they have a server of their own.">
        {input('startCommand', 'The "start" script')}
      </Field>
      <Field label="Lasting folders" hint="Folders the live app saves files in, kept between deployments. Each deployment then interrupts the app for some seconds.">
        {input('storage', 'data, uploads')}
      </Field>
      <Field label="Node version" hint="20, 22 or 24.">{input('nodeVersion', '22')}</Field>
      <Field label="Health path" hint="Must answer below 500 before the app goes live.">{input('healthPath', '/')}</Field>
    </div>
  );
}
