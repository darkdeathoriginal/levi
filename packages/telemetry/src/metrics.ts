export interface Sample {
  name: string;
  labels: Record<string, string>;
  value: number;
}

export interface MetricScope {
  project: string;
  /** One deployment, or everything that was built for production. */
  deployment?: string;
}

export interface MetricPoint {
  /** Seconds since 1970. */
  time: number;
  value: number | null;
}

export const RANGES = {
  '1h': { label: 'Last hour', seconds: 3_600, step: 30 },
  '24h': { label: 'Last 24 hours', seconds: 86_400, step: 600 },
  '7d': { label: 'Last 7 days', seconds: 604_800, step: 3_600 },
  '30d': { label: 'Last 30 days', seconds: 2_592_000, step: 14_400 },
} as const;
export type Range = keyof typeof RANGES;

export interface MetricTotals {
  requests: number;
  errorPercent: number | null;
  /** Seconds in which 95% of the requests were answered. */
  p95: number | null;
  memory: number | null;
  memoryLimit: number | null;
}

export interface ProjectMetrics {
  totals: MetricTotals;
  requests: MetricPoint[];
  errors: MetricPoint[];
  p50: MetricPoint[];
  p95: MetricPoint[];
  cpu: MetricPoint[];
  memory: MetricPoint[];
}

/** What one project adds to the figures of all of them. */
export interface ProjectShare {
  requests: number;
  errorPercent: number | null;
  p95: number | null;
  /** Percent of one processor core, on average over the whole time. */
  cpu: number | null;
  memory: number | null;
}

const TIMEOUT_MS = 15_000;
/** Samples come every 15 seconds. A rate needs a few of them. */
const MIN_WINDOW = 60;

const escape = (text: string) => text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

export const toPrometheusText = (samples: Sample[]): string =>
  samples
    .map(({ name, labels, value }) => `${name}{${Object.entries(labels).map(([k, v]) => `${k}="${escape(v)}"`).join(',')}} ${value}\n`)
    .join('');

/** Without a project: the production of all of them. */
function selector({ project, deployment }: Partial<MetricScope>, extra = ''): string {
  for (const value of [project, deployment]) if (value !== undefined && !/^[a-z0-9-]{1,64}$/.test(value)) throw new Error('Not an id');
  return `{${project ? `project="${project}",` : ''}${deployment ? `deployment="${deployment}"` : 'target="production"'}${extra}}`;
}

/** Percent of the requests that were answered with 500 or above. Nothing if there were no requests. */
const errorShare = (scope: Partial<MetricScope>, window: string) =>
  `100 * (sum(increase(levi_requests_total${selector(scope, ',status="5xx"')}${window})) default 0) / (sum(increase(levi_requests_total${selector(scope)}${window})) > 0)`;
const quantile = (scope: Partial<MetricScope>, q: number, window: string) =>
  `histogram_quantile(${q}, sum(increase(levi_request_seconds_bucket${selector(scope)}${window})) by (le))`;

/** VictoriaMetrics. */
export class MetricStore {
  readonly #url: string;

  constructor(url: string) {
    this.#url = url;
  }

  async #post(path: string, body: string | URLSearchParams): Promise<string> {
    const response = await fetch(this.#url + path, { method: 'POST', body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await response.text();
    if (!response.ok) throw new Error(`The metric store answered ${response.status}: ${text.slice(0, 200)}`);
    return text;
  }

  async insert(samples: Sample[]): Promise<void> {
    if (samples.length) await this.#post('/api/v1/import/prometheus', toPrometheusText(samples));
  }

  async forget(project: string): Promise<void> {
    await this.#post('/api/v1/admin/tsdb/delete_series', new URLSearchParams({ 'match[]': `{project="${project}"}` }));
  }

  async #range(query: string, start: number, end: number, step: number): Promise<MetricPoint[]> {
    const options = { query, start: String(start), end: String(end), step: `${step}s`, latency_offset: '1s' };
    const { data } = JSON.parse(await this.#post('/api/v1/query_range', new URLSearchParams(options))) as {
      data: { result: { values: [number, string][] }[] };
    };
    const known = new Map((data.result[0]?.values ?? []).map(([time, value]) => [time, Number(value)]));
    const points: MetricPoint[] = [];
    for (let time = start; time <= end; time += step) {
      const value = known.get(time);
      points.push({ time, value: value !== undefined && Number.isFinite(value) ? value : null });
    }
    return points;
  }

  async #results(query: string, time: number): Promise<{ labels: Record<string, string>; value: number }[]> {
    const options = { query, time: String(time), latency_offset: '1s' };
    const { data } = JSON.parse(await this.#post('/api/v1/query', new URLSearchParams(options))) as {
      data: { result: { metric: Record<string, string>; value: [number, string] }[] };
    };
    return data.result.map((r) => ({ labels: r.metric, value: Number(r.value[1]) })).filter((r) => Number.isFinite(r.value));
  }

  async #now(query: string, time: number): Promise<number | null> {
    return (await this.#results(query, time))[0]?.value ?? null;
  }

  async #byProject(query: string, time: number): Promise<Map<string, number>> {
    return new Map((await this.#results(query, time)).map(({ labels, value }) => [labels.project!, value]));
  }

  /** The figures of a whole period, up to now. */
  totals(scope: MetricScope, seconds: number): Promise<MetricTotals> {
    return this.#totals(scope, seconds);
  }

  async #totals(scope: Partial<MetricScope>, seconds: number): Promise<MetricTotals> {
    const now = Math.floor(Date.now() / 1000);
    const whole = `[${seconds}s]`;
    const all = selector(scope);
    const [requests, errorPercent, p95, memory, memoryLimit] = await Promise.all([
      this.#now(`sum(increase(levi_requests_total${all}${whole}))`, now),
      this.#now(errorShare(scope, whole), now),
      this.#now(quantile(scope, 0.95, whole), now),
      this.#now(`sum(max(levi_memory_bytes${all}) by (project))`, now),
      this.#now(`sum(max(last_over_time(levi_memory_limit_bytes${all}${whole})) by (project))`, now),
    ]);
    return { requests: Math.round(requests ?? 0), errorPercent, p95, memory, memoryLimit };
  }

  project(scope: MetricScope, range: Range): Promise<ProjectMetrics> {
    // The highest value, because that is what comes near the limit.
    return this.#figures(scope, range, 'max_over_time');
  }

  /** The production of all projects together. */
  async everything(range: Range): Promise<ProjectMetrics & { projects: Map<string, ProjectShare> }> {
    // Each app has its highest value at another moment, so adding those would show memory that was never in use.
    const [figures, projects] = await Promise.all([this.#figures({}, range, 'avg_over_time'), this.#shares(RANGES[range].seconds)]);
    return { ...figures, projects };
  }

  async #shares(seconds: number): Promise<Map<string, ProjectShare>> {
    const now = Math.floor(Date.now() / 1000);
    const whole = `[${seconds}s]`;
    const all = selector({});
    const [requests, failed, p95, cpu, memory] = await Promise.all([
      this.#byProject(`sum(increase(levi_requests_total${all}${whole})) by (project)`, now),
      this.#byProject(`sum(increase(levi_requests_total${selector({}, ',status="5xx"')}${whole})) by (project)`, now),
      this.#byProject(`histogram_quantile(0.95, sum(increase(levi_request_seconds_bucket${all}${whole})) by (project, le))`, now),
      this.#byProject(`sum(increase(levi_cpu_seconds_total${all}${whole})) by (project) / ${seconds} * 100`, now),
      this.#byProject(`max(levi_memory_bytes${all}) by (project)`, now),
    ]);
    const ids = new Set([requests, p95, cpu, memory].flatMap((m) => [...m.keys()]));
    return new Map(
      [...ids].map((id) => {
        const count = requests.get(id) ?? 0;
        return [
          id,
          {
            requests: Math.round(count),
            errorPercent: count > 0 ? ((failed.get(id) ?? 0) / count) * 100 : null,
            p95: p95.get(id) ?? null,
            cpu: cpu.get(id) ?? null,
            memory: memory.get(id) ?? null,
          },
        ];
      }),
    );
  }

  async #figures(scope: Partial<MetricScope>, range: Range, memoryOver: 'max_over_time' | 'avg_over_time'): Promise<ProjectMetrics> {
    const { seconds, step } = RANGES[range];
    const now = Math.floor(Date.now() / 1000);
    const end = Math.floor(now / step) * step;
    const start = end - seconds;
    const window = `[${Math.max(step, MIN_WINDOW)}s]`;
    const all = selector(scope);
    const series = (query: string) => this.#range(query, start, end, step);

    const [totals, requests, errors, p50, p95, cpu, memory] = await Promise.all([
      this.#totals(scope, seconds),
      series(`(sum(rate(levi_requests_total${all}${window})) default 0) * 60`),
      series(errorShare(scope, window)),
      series(quantile(scope, 0.5, window)),
      series(quantile(scope, 0.95, window)),
      // During a switch two versions run at once. Showing the busier one is closer to the truth than adding them.
      series(`sum(max(sum(rate(levi_cpu_seconds_total${all}${window})) by (project, deployment)) by (project)) * 100`),
      series(`sum(max(${memoryOver}(levi_memory_bytes${all}${window})) by (project))`),
    ]);
    return { totals, requests, errors, p50, p95, cpu, memory };
  }
}
