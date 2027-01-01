import type { DeploymentState } from '@levi/core';

const LOOK: Record<DeploymentState, { label: string; color: string; moving?: boolean }> = {
  waiting: { label: 'Needs approval', color: 'bg-wait' },
  queued: { label: 'Queued', color: 'bg-muted' },
  building: { label: 'Building', color: 'bg-wait', moving: true },
  starting: { label: 'Starting', color: 'bg-wait', moving: true },
  ready: { label: 'Ready', color: 'bg-good' },
  failed: { label: 'Failed', color: 'bg-bad' },
  canceled: { label: 'Canceled', color: 'bg-muted' },
};

/** Only next to a word or with a name for screen readers: a colour alone says nothing to many people. */
export function StateDot({ state, named }: { state: DeploymentState; named?: boolean }) {
  const { label, color, moving } = LOOK[state];
  return (
    <>
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${color} ${moving ? 'motion-safe:animate-pulse' : ''}`} />
      {named && <span className="sr-only">{label}</span>}
    </>
  );
}

/** A paused version works, but waits for its next visitor. */
export function StateBadge({ state, paused }: { state: DeploymentState; paused?: boolean }) {
  if (paused && state === 'ready') {
    return (
      <span className="inline-flex items-center gap-2 whitespace-nowrap">
        <span aria-hidden className="size-2 shrink-0 rounded-full border border-good" />
        Paused
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <StateDot state={state} />
      {LOOK[state].label}
    </span>
  );
}

export function LiveBadge() {
  return <span className="rounded-full border border-good/50 px-2 text-xs leading-5 font-medium text-good">Live</span>;
}
