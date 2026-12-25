'use client';

import { usePathname, useRouter } from 'next/navigation';

export function FileSelect({ value, files }: { value: string; files: { path: string; name: string }[] }) {
  const router = useRouter();
  const path = usePathname();
  if (files.length === 1) return <p className="font-mono text-[13px] text-muted">{files[0]!.name}</p>;
  return (
    <select className="input w-auto max-w-full justify-self-start" aria-label="Database" value={value} onChange={(e) => router.push(`${path}?${new URLSearchParams({ file: e.target.value })}`)}>
      {!files.some((f) => f.path === value) && <option value={value}>{value}</option>}
      {files.map((f) => (
        <option key={f.path} value={f.path}>
          {f.name}
        </option>
      ))}
    </select>
  );
}
