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

export interface ProjectMetrics {
  totals: { requests: number; errorPercent: number | null; p95: number | null; memory: number | null };
  memoryLimit: number | null;
  requests: MetricPoint[];
  errors: MetricPoint[];
  p50: MetricPoint[];
  p95: MetricPoint[];
  cpu: MetricPoint[];
  memory: MetricPoint[];
}

const TIMEOUT_MS = 15_000;
/** Samples come every 15 seconds. A rate needs a few of them. */
const MIN_WINDOW = 60;

const escape = (text: string) => text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');

export const toPrometheusText = (samples: Sample[]): string =>
  samples
    .map(({ name, labels, value }) => `${name}{${Object.entries(labels).map(([k, v]) => `${k}="${escape(v)}"`).join(',')}} ${value}\n`)
    .join('');

function selector({ project, deployment }: MetricScope, extra = ''): string {
  for (const value of [project, deployment]) if (value !== undefined && !/^[a-z0-9-]{1,64}$/.test(value)) throw new Error('Not an id');
  return `{project="${project}",${deployment ? `deployment="${deployment}"` : 'target="production"'}${extra}}`;
}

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

  async #now(query: string, time: number): Promise<number | null> {
    const options = { query, time: String(time), latency_offset: '1s' };
    const { data } = JSON.parse(await this.#post('/api/v1/query', new URLSearchParams(options))) as {
      data: { result: { value: [number, string] }[] };
    };
    const value = Number(data.result[0]?.value[1] ?? Number.NaN);
    return Number.isFinite(value) ? value : null;
  }

  async project(scope: MetricScope, range: Range): Promise<ProjectMetrics> {
    const { seconds, step } = RANGES[range];
    const now = Math.floor(Date.now() / 1000);
    const end = Math.floor(now / step) * step;
    const start = end - seconds;
    const window = `[${Math.max(step, MIN_WINDOW)}s]`;
    const whole = `[${seconds}s]`;
    const all = selector(scope);
    const failed = selector(scope, ',status="5xx"');
    const share = (w: string) =>
      `100 * (sum(increase(levi_requests_total${failed}${w})) default 0) / (sum(increase(levi_requests_total${all}${w})) > 0)`;
    const quantile = (q: number, w: string) => `histogram_quantile(${q}, sum(increase(levi_request_seconds_bucket${all}${w})) by (le))`;
    const series = (query: string) => this.#range(query, start, end, step);

    const [requests, errors, p50, p95, cpu, memory, total, errorPercent, p95Total, memoryNow, memoryLimit] = await Promise.all([
      series(`(sum(rate(levi_requests_total${all}${window})) default 0) * 60`),
      series(share(window)),
      series(quantile(0.5, window)),
      series(quantile(0.95, window)),
      // During a switch two versions run at once. Showing the busier one is closer to the truth than adding them.
      series(`max(sum(rate(levi_cpu_seconds_total${all}${window})) by (deployment)) * 100`),
      series(`max(max_over_time(levi_memory_bytes${all}${window}))`),
      this.#now(`sum(increase(levi_requests_total${all}${whole}))`, now),
      this.#now(share(whole), now),
      this.#now(quantile(0.95, whole), now),
      this.#now(`max(levi_memory_bytes${all})`, now),
      this.#now(`max(last_over_time(levi_memory_limit_bytes${all}${whole}))`, now),
    ]);
    const totals = { requests: Math.round(total ?? 0), errorPercent, p95: p95Total, memory: memoryNow };
    return { totals, memoryLimit, requests, errors, p50, p95, cpu, memory };
  }
}
