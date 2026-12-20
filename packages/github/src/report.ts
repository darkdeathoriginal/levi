import type { DeploymentState } from '@levi/core';

export const commentMarker = (projectId: string) => `<!-- levi:${projectId} -->`;

export interface CommentInput {
  projectId: string;
  slug: string;
  isOpen: boolean;
  previewUrl: string;
  dashboardUrl: string;
  deployment: { id: string; state: DeploymentState; commitSha: string | null };
}

const STATUS: Record<DeploymentState, string> = {
  waiting: 'Waiting for approval',
  queued: 'Queued',
  building: 'Building',
  starting: 'Starting',
  ready: 'Ready',
  failed: 'Failed',
  canceled: 'Canceled',
};

/** The one comment Levi keeps on a pull request. It has nothing from the pull request itself in it. */
export function renderComment({ projectId, slug, isOpen, previewUrl, dashboardUrl, deployment }: CommentInput): string {
  const details = `${dashboardUrl}/projects/${slug}/deployments/${deployment.id}`;
  const commit = deployment.commitSha ? `\`${deployment.commitSha.slice(0, 7)}\`` : '';
  if (!isOpen) return `${commentMarker(projectId)}\n**${slug}**: the preview was removed, because this pull request is closed.\n`;
  const preview = deployment.state === 'ready' ? `[Open the preview](${previewUrl})` : '';
  const note =
    deployment.state === 'waiting'
      ? `\nThis code comes from a fork. Someone from the team has to [approve it](${details}) before it is built.\n`
      : '';
  return `${commentMarker(projectId)}
| Project | Status | Preview | Commit |
|---|---|---|---|
| **${slug}** | [${STATUS[deployment.state]}](${details}) | ${preview} | ${commit} |
${note}`;
}
