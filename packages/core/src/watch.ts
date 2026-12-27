/** Decides from single looks at an app when to warn, so that a short break or one crash does not wake anyone. */
export const CRASHES = 3;
export const CRASH_WINDOW_MS = 10 * 60_000;

export interface Look {
  at: number;
  /** What is wrong right now, such as "it does not answer". */
  problem?: string;
  /** How often Docker has restarted this container so far. */
  restarts: number;
}

export interface Watched {
  failingSince?: number;
  fineSince?: number;
  /** Looks of the last minutes, oldest first. The first one is from before the window, if there is one. */
  restarts: { at: number; count: number }[];
}

export interface WatchTimes {
  /** A problem has to last this long. */
  afterMs: number;
  /** An app has to be fine for this long before a warning ends. */
  settleMs: number;
}

/** What to warn about after this look, if anything. `known` is the warning that is already out. */
export function watch(
  before: Watched | undefined,
  { at, problem, restarts }: Look,
  known: string | undefined,
  { afterMs, settleMs }: WatchTimes,
): { state: Watched; warning: string | undefined } {
  // Fewer than before: Levi has replaced the container.
  const same = before?.restarts.length && before.restarts.at(-1)!.count <= restarts ? before.restarts : [];
  const samples = [...same, { at, count: restarts }];
  while (samples.length > 1 && samples[1]!.at <= at - CRASH_WINDOW_MS) samples.shift();
  const state: Watched = {
    restarts: samples,
    ...(problem ? { failingSince: before?.failingSince ?? at } : { fineSince: before?.fineSince ?? at }),
  };

  const crashes = restarts - samples[0]!.count;
  let warning: string | undefined;
  if (crashes >= CRASHES) warning = `keeps crashing: it was restarted ${crashes} times in the last ${CRASH_WINDOW_MS / 60_000} minutes`;
  else if (problem && at - state.failingSince! >= afterMs) warning = `is down: ${problem}`;
  else if (known && (problem || at - state.fineSince! < settleMs)) warning = known;
  return { state, warning };
}

/** "3 minutes", "2 hours", "4 days" */
export function duration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  const [n, unit] = minutes < 120 ? [minutes, 'minute'] : minutes < 48 * 60 ? [Math.round(minutes / 60), 'hour'] : [Math.round(minutes / 1440), 'day'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}
