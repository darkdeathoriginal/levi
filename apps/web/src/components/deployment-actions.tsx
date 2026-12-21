import { isFinished } from '@levi/core';
import type { Deployment, Project } from '@levi/db';
import { ExternalLink, GitCommitHorizontal, MoreHorizontal, ScrollText } from 'lucide-react';
import Link from 'next/link';
import { approveAction, cancelAction, type FormState, promoteAction, redeployAction } from '../app/actions.ts';
import { commitUrl } from '../lib/format.ts';
import { ActionButton } from './action-button.tsx';
import { Menu } from './menu.tsx';

interface Props {
  project: Project;
  deployment: Deployment;
  live: Pick<Deployment, 'id' | 'number'> | undefined;
}

interface Choice {
  name: string;
  pending?: string;
  primary?: boolean;
  run: () => Promise<FormState>;
}

/** What can be done with a deployment right now, or why nothing can. */
function choices({ project, deployment, live }: Props): Choice[] | string {
  const { slug } = project;
  const { id, state } = deployment;
  if (state === 'waiting') {
    return [
      { name: 'Approve and build', primary: true, run: approveAction.bind(null, slug, id) },
      { name: 'Dismiss', run: cancelAction.bind(null, slug, id) },
    ];
  }
  if (!isFinished(state)) {
    return deployment.cancelRequestedAt ? 'Canceling…' : [{ name: 'Cancel', pending: 'Canceling…', run: cancelAction.bind(null, slug, id) }];
  }
  if (project.requestedDeploymentId === id) return 'Going live…';
  const again: Choice = { name: 'Redeploy', pending: 'Starting…', run: redeployAction.bind(null, slug, id) };
  // Its image is cleaned up after a while; then the commit has to be built again.
  // Previews cannot go live: they were built with the preview variables.
  if (state === 'ready' && deployment.target === 'production' && deployment.image && id !== live?.id) {
    const older = live && deployment.number < live.number;
    return [{ name: older ? 'Roll back to this' : 'Make live', pending: 'Going live…', run: promoteAction.bind(null, slug, id) }, again];
  }
  return [again];
}

/** As buttons, on the page of one deployment. */
export function DeploymentButtons(props: Props) {
  const list = choices(props);
  if (typeof list === 'string') return <span className="text-wait">{list}</span>;
  return list.map(({ name, pending, primary, run }) => (
    <ActionButton key={name} action={run} pending={pending} className={primary ? 'button button-primary' : 'button'}>
      {name}
    </ActionButton>
  ));
}

/** As a menu, on a line of a list. */
export function DeploymentMenu(props: Props & { visitUrl?: string }) {
  const { project, deployment, visitUrl } = props;
  const list = choices(props);
  const commit = commitUrl(project.repoUrl, deployment.commitSha);
  return (
    <Menu
      label={`Actions for ${deployment.commitMessage ?? deployment.id}`}
      className="button-icon"
      trigger={<MoreHorizontal aria-hidden className="size-4" />}
    >
      {typeof list === 'string' ? (
        <p className="px-2 py-1.5 text-muted">{list}</p>
      ) : (
        list.map(({ name, pending, run }) => (
          <ActionButton key={name} action={run} pending={pending} className="menu-item" wide>
            {name}
          </ActionButton>
        ))
      )}
      <div className="mt-1 border-t border-line pt-1">
        {visitUrl && (
          <a href={visitUrl} target="_blank" rel="noreferrer" className="menu-item">
            <ExternalLink aria-hidden className="size-4 text-muted" />
            Visit
          </a>
        )}
        {deployment.state === 'ready' && (
          <Link href={`/projects/${project.slug}/logs?deployment=${deployment.id}`} className="menu-item">
            <ScrollText aria-hidden className="size-4 text-muted" />
            App logs
          </Link>
        )}
        {commit && (
          <a href={commit} target="_blank" rel="noreferrer" className="menu-item">
            <GitCommitHorizontal aria-hidden className="size-4 text-muted" />
            Commit on GitHub
          </a>
        )}
      </div>
    </Menu>
  );
}
