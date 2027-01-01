import type { Deployment } from '@levi/db';
import { startAction } from '../app/actions.ts';
import { timeAgo } from '../lib/format.ts';
import { ActionButton } from './action-button.tsx';

/** Says why a version does not run, and starts it without waiting for a visitor. */
export function PausedNote({ slug, deployment }: { slug: string; deployment: Pick<Deployment, 'id' | 'pausedAt'> }) {
  if (!deployment.pausedAt) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p className="text-muted">Paused {timeAgo(deployment.pausedAt)}, because nobody used it. The next visitor starts it and waits a few seconds.</p>
      <ActionButton action={startAction.bind(null, slug, deployment.id)} pending="Starting…">
        Start now
      </ActionButton>
    </div>
  );
}
