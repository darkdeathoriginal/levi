import { isFinished } from '@levi/core';
import type { Deployment, Project } from '@levi/db';
import { approveAction, cancelAction, promoteAction, redeployAction } from '../app/actions.ts';
import { ActionButton } from './action-button.tsx';

interface Props {
  project: Project;
  deployment: Deployment;
  live: Deployment | undefined;
}

/** What can be done with a deployment right now. */
export function DeploymentActions({ project, deployment, live }: Props) {
  const { slug } = project;
  const { id } = deployment;
  if (deployment.state === 'waiting') {
    return (
      <div className="flex flex-wrap gap-2">
        <ActionButton action={approveAction.bind(null, slug, id)} className="button button-primary">
          Approve and build
        </ActionButton>
        <ActionButton action={cancelAction.bind(null, slug, id)}>Dismiss</ActionButton>
      </div>
    );
  }
  if (!isFinished(deployment.state)) {
    if (deployment.cancelRequestedAt) return <span className="text-sm text-muted">Canceling…</span>;
    return (
      <ActionButton action={cancelAction.bind(null, slug, id)} pending="Canceling…">
        Cancel
      </ActionButton>
    );
  }
  if (project.requestedDeploymentId === id) return <span className="text-sm text-copper">Going live…</span>;
  // Its image is cleaned up after a while; then the commit has to be built again.
  // Previews cannot go live: they were built with the preview variables.
  if (deployment.state === 'ready' && deployment.target === 'production' && deployment.image && id !== live?.id) {
    const older = live && deployment.number < live.number;
    return (
      <ActionButton action={promoteAction.bind(null, slug, id)} pending="Going live…">
        {older ? 'Roll back to this' : 'Make live'}
      </ActionButton>
    );
  }
  return (
    <ActionButton action={redeployAction.bind(null, slug, id)} pending="Starting…">
      Redeploy
    </ActionButton>
  );
}
