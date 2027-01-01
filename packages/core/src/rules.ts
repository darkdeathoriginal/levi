export const DEPLOYMENT_STATES = ['waiting', 'queued', 'building', 'starting', 'ready', 'failed', 'canceled'] as const;
export type DeploymentState = (typeof DEPLOYMENT_STATES)[number];

const NEXT: Record<DeploymentState, readonly DeploymentState[]> = {
  // Code from a fork: someone has to approve it first.
  waiting: ['queued', 'canceled'],
  queued: ['building', 'canceled'],
  // Back to queued: the worker stopped part-way and the deployment is tried again.
  building: ['starting', 'failed', 'canceled', 'queued'],
  starting: ['ready', 'failed', 'canceled', 'queued'],
  ready: [],
  failed: [],
  canceled: [],
};

export const canTransition = (from: DeploymentState, to: DeploymentState) => NEXT[from].includes(to);
export const isFinished = (state: DeploymentState) => NEXT[state].length === 0;

/** Whether the state will change without anyone doing something. */
export const isMoving = (state: DeploymentState) => !isFinished(state) && state !== 'waiting';

export interface DeploymentRef {
  id: string;
  /** Increases with every deployment, so it orders them by creation. */
  number: number;
  branch: string;
  state: DeploymentState;
  /** Set when its branch or pull request was closed. */
  retiredAt: Date | null;
  target?: 'production' | 'preview';
  /** Set while it is stopped because nobody uses it. The next visitor starts it. */
  pausedAt?: Date | null;
}

/** Which versions stop while nobody uses them. */
export const PAUSE_CHOICES = ['previews', 'all', 'never'] as const;
export type PauseChoice = (typeof PAUSE_CHOICES)[number];

/** Files without a server need almost no memory, so they always stay. */
export const mayPause = (
  project: { pause: PauseChoice; productionDeploymentId: string | null },
  deployment: { id: string; kind: 'server' | 'static' | null },
) => deployment.kind === 'server' && (project.pause === 'all' || (project.pause === 'previews' && deployment.id !== project.productionDeploymentId));

export interface ProjectRef {
  productionBranch: string;
  autoPromote: boolean;
}

/** Whether a deployment that just became ready should take over production. */
export function shouldAutoPromote(
  project: ProjectRef,
  candidate: Pick<DeploymentRef, 'number' | 'branch'>,
  current: Pick<DeploymentRef, 'number'> | undefined,
): boolean {
  if (!project.autoPromote || candidate.branch !== project.productionBranch) return false;
  return !current || candidate.number > current.number;
}

/** Going back to an older deployment pauses automatic promotion, or the next push would undo it. */
export const pausesAutoPromote = (
  target: Pick<DeploymentRef, 'number'>,
  current: Pick<DeploymentRef, 'number'> | undefined,
) => current !== undefined && target.number < current.number;

/**
 * What should be running: production, plus the newest ready deployment of every open branch. If the app keeps
 * data, only the live version may have it, so other versions of the production branch do not run.
 */
export function wantedDeployments<T extends DeploymentRef>(
  deployments: readonly T[],
  productionId: string | null,
  keepsData = false,
): T[] {
  const newest = new Map<string, T>();
  for (const d of deployments) {
    if (d.state !== 'ready' || d.retiredAt || (keepsData && d.target === 'production')) continue;
    const seen = newest.get(d.branch);
    if (!seen || d.number > seen.number) newest.set(d.branch, d);
  }
  const wanted = new Set(newest.values());
  const production = deployments.find((d) => d.id === productionId && d.state === 'ready');
  if (production) wanted.add(production);
  return [...wanted].sort((a, b) => a.number - b.number);
}

/**
 * Images worth keeping: anything that should be running, and the newest few that can go live, so a
 * rollback is quick. Previews do not count, or many of them would push out the versions to go back to.
 */
export function imagesToKeep(
  deployments: readonly (DeploymentRef & { target: 'production' | 'preview' })[],
  productionId: string | null,
  keep: number,
): Set<string> {
  const ready = deployments
    .filter((d) => d.state === 'ready' && d.target === 'production')
    .sort((a, b) => b.number - a.number);
  return new Set([...ready.slice(0, keep), ...wantedDeployments(deployments, productionId)].map((d) => d.id));
}
