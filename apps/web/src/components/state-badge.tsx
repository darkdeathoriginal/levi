import type { DeploymentState } from '@levi/core';

const LOOK: Record<DeploymentState, { label: string; color: string; moving?: boolean }> = {
  waiting: { label: 'Needs approval', color: 'text-copper' },
  queued: { label: 'Queued', color: 'text-muted' },
  building: { label: 'Building', color: 'text-copper', moving: true },
  starting: { label: 'Starting', color: 'text-copper', moving: true },
  ready: { label: 'Ready', color: 'text-good' },
  failed: { label: 'Failed', color: 'text-bad' },
  canceled: { label: 'Canceled', color: 'text-muted' },
};

export function StateBadge({ state }: { state: DeploymentState }) {
  const { label, color, moving } = LOOK[state];
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${color}`}>
      <span aria-hidden className={`size-2 rounded-full bg-current ${moving ? 'motion-safe:animate-pulse' : ''}`} />
      {label}
    </span>
  );
}

export function LiveBadge() {
  return <span className="rounded border border-good/50 px-1.5 text-xs leading-5 font-semibold text-good">Live</span>;
}
