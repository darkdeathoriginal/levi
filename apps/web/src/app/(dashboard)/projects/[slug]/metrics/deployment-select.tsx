'use client';

import { useRouter } from 'next/navigation';

interface Props {
  range: string;
  value: string;
  deployments: { id: string; name: string }[];
}

export function DeploymentSelect({ range, value, deployments }: Props) {
  const router = useRouter();
  return (
    <select
      className="input w-auto max-w-72"
      aria-label="Deployment"
      value={value}
      onChange={(e) => router.push(`?${new URLSearchParams({ range, ...(e.target.value ? { deployment: e.target.value } : {}) })}`)}
    >
      <option value="">Production</option>
      {value && !deployments.some((d) => d.id === value) && <option value={value}>{value}</option>}
      {deployments.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </select>
  );
}
