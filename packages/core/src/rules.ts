export const DEPLOYMENT_STATES = ['queued', 'building', 'starting', 'ready', 'failed', 'canceled'] as const;
export type DeploymentState = (typeof DEPLOYMENT_STATES)[number];

const NEXT: Record<DeploymentState, readonly DeploymentState[]> = {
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

export interface DeploymentRef {
  id: string;
  /** Increases with every deployment, so it orders them by creation. */
  number: number;
  branch: string;
  state: DeploymentState;
}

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

/** What should be running: production, plus the newest ready deployment of every branch. */
export function wantedDeployments<T extends DeploymentRef>(deployments: readonly T[], productionId: string | null): T[] {
  const newest = new Map<string, T>();
  for (const d of deployments) {
    if (d.state !== 'ready') continue;
    const seen = newest.get(d.branch);
    if (!seen || d.number > seen.number) newest.set(d.branch, d);
  }
  const wanted = new Set(newest.values());
  const production = deployments.find((d) => d.id === productionId && d.state === 'ready');
  if (production) wanted.add(production);
  return [...wanted].sort((a, b) => a.number - b.number);
}

/** Images worth keeping so a rollback is quick: the newest few, and anything that should be running. */
export function imagesToKeep(deployments: readonly DeploymentRef[], productionId: string | null, keep: number): Set<string> {
  const ready = deployments.filter((d) => d.state === 'ready').sort((a, b) => b.number - a.number);
  return new Set([...ready.slice(0, keep), ...wantedDeployments(deployments, productionId)].map((d) => d.id));
}
