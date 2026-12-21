'use client';

import { usePathname, useRouter } from 'next/navigation';

export interface FilterValues {
  branch: string;
  state: string;
  target: string;
}

const STATES = [
  ['', 'Every state'],
  ['moving', 'In progress'],
  ['ready', 'Ready'],
  ['failed', 'Failed'],
  ['canceled', 'Canceled'],
  ['waiting', 'Needs approval'],
] as const;
const TARGETS = [
  ['', 'Production and preview'],
  ['production', 'Production'],
  ['preview', 'Preview'],
] as const;

/** The filter is in the address, so it can be shared and survives a reload. */
export function DeploymentFilters({ values, branches }: { values: FilterValues; branches?: string[] }) {
  const router = useRouter();
  const path = usePathname();
  function set(change: Partial<FilterValues>) {
    const chosen = Object.entries({ ...values, ...change }).filter(([, value]) => value);
    router.push(chosen.length ? `${path}?${new URLSearchParams(chosen)}` : path);
  }
  const select = (name: string, key: keyof FilterValues, options: readonly (readonly [string, string])[]) => (
    <select className="input w-auto max-w-56" aria-label={name} value={values[key]} onChange={(e) => set({ [key]: e.target.value })}>
      {options.map(([value, text]) => (
        <option key={value} value={value}>
          {text}
        </option>
      ))}
    </select>
  );
  return (
    <div className="mb-3 flex flex-wrap gap-2">
      {branches && select('Branch', 'branch', [['', 'Every branch'], ...branches.map((b) => [b, b] as const)])}
      {select('State', 'state', STATES)}
      {select('Target', 'target', TARGETS)}
      {Object.values(values).some(Boolean) && (
        <button type="button" className="button border-transparent bg-transparent text-muted" onClick={() => router.push(path)}>
          Clear
        </button>
      )}
    </div>
  );
}
