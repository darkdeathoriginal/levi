// The figures of all projects together, from a store of its own with numbers that are known.
import { execFileSync, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { MetricStore, type ProjectMetrics } from '@levi/telemetry';

const NAME = 'levi-e2e-metrics';
const MB = 1024 * 1024;
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const remove = () => void spawnSync('docker', ['rm', '--force', NAME]);
let url: string;
let store: MetricStore;

/** One reading every 15 seconds for a bit more than the last hour, or for a part of it. */
function readings(name: string, labels: Record<string, string>, valueAt: (seconds: number) => number, from = 0, to = 3_900): string {
  const start = Math.floor(Date.now() / 1000) - 3_900;
  const text = Object.entries(labels).map(([k, v]) => `${k}="${v}"`).join(',');
  let lines = '';
  for (let s = from; s <= to; s += 15) lines += `${name}{${text}} ${valueAt(s - from)} ${(start + s) * 1000}\n`;
  return lines;
}

function app(project: string, deployment: string, target: string, of: { perMinute: number; failing: number; seconds: '0.1' | '1'; cores: number; mb: number }, from?: number, to?: number): string {
  const labels = { project, deployment, target };
  const requests = (s: number) => (s / 60) * of.perMinute;
  return [
    readings('levi_requests_total', { ...labels, status: '2xx' }, (s) => requests(s) * (1 - of.failing), from, to),
    readings('levi_requests_total', { ...labels, status: '5xx' }, (s) => requests(s) * of.failing, from, to),
    ...['0.1', '1', '+Inf'].map((le) => readings('levi_request_seconds_bucket', { ...labels, le }, (s) => (le === '0.1' && of.seconds === '1' ? 0 : requests(s)), from, to)),
    readings('levi_cpu_seconds_total', labels, (s) => s * of.cores, from, to),
    readings('levi_memory_bytes', labels, () => of.mb * MB, from, to),
    readings('levi_memory_limit_bytes', labels, () => 512 * MB, from, to),
  ].join('');
}

beforeAll(async () => {
  const image = docker('inspect', '--format', '{{.Config.Image}}', 'levi-metrics-1');
  remove();
  docker('run', '--detach', '--rm', '--name', NAME, '--publish', '127.0.0.1::8428', image);
  url = `http://${docker('port', NAME, '8428').split('\n')[0]}`;
  for (let i = 0; i < 100 && !(await fetch(`${url}/health`).catch(() => undefined))?.ok; i++) await sleep(200);
  store = new MetricStore(url);
  const body = [
    // Two versions of "busy" run at the same time for five minutes, as during a switch.
    app('busy', 'aaaaaaa1', 'production', { perMinute: 120, failing: 0.1, seconds: '0.1', cores: 0.5, mb: 100 }, 0, 2_100),
    app('busy', 'aaaaaaa2', 'production', { perMinute: 120, failing: 0.1, seconds: '0.1', cores: 0.5, mb: 100 }, 1_800, 3_900),
    app('calm', 'bbbbbbb1', 'production', { perMinute: 40, failing: 0, seconds: '1', cores: 0.75, mb: 250 }),
    app('calm', 'bbbbbbb2', 'preview', { perMinute: 1_000, failing: 1, seconds: '1', cores: 1, mb: 5_000 }),
  ].join('');
  const response = await fetch(`${url}/api/v1/import/prometheus`, { method: 'POST', body });
  expect(response.ok).toBe(true);
  // New samples can be found after a moment.
  await fetch(`${url}/internal/force_flush`, { method: 'POST' });
  for (let i = 0; i < 100 && (await store.everything('1h')).projects.size < 2; i++) await sleep(200);
}, 120_000);

afterAll(remove);

const last = (points: ProjectMetrics['cpu']) => points.at(-2)!.value;
const near = (actual: number | null | undefined, expected: number, share = 0.03) => {
  expect(actual).toBeGreaterThan(expected * (1 - share));
  expect(actual).toBeLessThan(expected * (1 + share));
};

it('adds up the production of all projects', async () => {
  const { totals, requests, errors, p50, p95, cpu, memory, projects } = await store.everything('1h');
  // Both versions of "busy" answered requests, so those of the five minutes count twice.
  near(totals.requests, 60 * 160 + 5 * 120);
  near(totals.errorPercent, (100 * 0.1 * 65 * 120) / (65 * 120 + 60 * 40));
  expect(totals.memory).toBe(350 * MB);
  near(last(requests), 160);
  near(last(errors), (100 * 12) / 160);
  // Three of four requests are fast. An average of both apps would hide the slow ones.
  expect(last(p50)).toBeLessThan(0.1);
  expect(last(p95)).toBeGreaterThan(0.5);
  near(last(cpu), 125);
  expect(last(memory)).toBe(350 * MB);
  // In the switch, the memory of one version counts, not of both.
  for (const { value } of memory) if (value !== null) expect(value).toBe(350 * MB);

  expect([...projects.keys()].sort()).toEqual(['busy', 'calm']);
  const busy = projects.get('busy')!;
  const calm = projects.get('calm')!;
  near(busy.requests, 65 * 120);
  near(calm.requests, 60 * 40);
  expect(busy.requests + calm.requests).toBeCloseTo(totals.requests, -1);
  near(busy.errorPercent, 10);
  expect(calm.errorPercent).toBe(0);
  expect(busy.p95).toBeLessThan(0.11);
  expect(calm.p95).toBeGreaterThan(0.5);
  near(calm.cpu, 75);
  expect(busy.memory).toBe(100 * MB);
  expect(calm.memory).toBe(250 * MB);
});

it('still gives the figures of one project, and of one deployment', async () => {
  const one = await store.project({ project: 'calm' }, '1h');
  near(one.totals.requests, 60 * 40);
  expect(one.totals).toMatchObject({ errorPercent: 0, memory: 250 * MB, memoryLimit: 512 * MB });
  near(last(one.cpu), 75);
  const preview = await store.project({ project: 'calm', deployment: 'bbbbbbb2' }, '1h');
  near(preview.totals.requests, 60 * 1_000);
  expect(preview.totals).toMatchObject({ memory: 5_000 * MB });
  await expect(store.project({ project: 'x"} or {a="' }, '1h')).rejects.toThrow('Not an id');
  await expect(store.project({ project: '' }, '1h')).rejects.toThrow('Not an id');
});

it('is not confused when WebSockets are no longer counted in the response times', async () => {
  const labels = { project: 'game', deployment: 'ccccccc1', target: 'production' };
  // Five fast requests and one long connection, all before the last hour. Halfway, a new version of Levi leaves the connection out.
  const before = ['0.1', '10', '+Inf'].map((le) => readings('levi_request_seconds_bucket', { ...labels, le }, () => (le === '+Inf' ? 6 : 5), 0, 2_000));
  const after = ['0.1', '10', '+Inf'].map((le) => readings('levi_request_seconds_bucket', { ...labels, le, protocol: 'http' }, () => 5, 2_015, 3_900));
  await fetch(`${url}/api/v1/import/prometheus`, { method: 'POST', body: [...before, ...after, readings('levi_memory_bytes', labels, () => MB)].join('') });
  await fetch(`${url}/internal/force_flush`, { method: 'POST' });
  for (let i = 0; i < 100 && !(await store.everything('1h')).projects.has('game'); i++) await sleep(200);
  expect((await store.everything('1h')).projects.get('game')!.p95 ?? 0).toBeLessThanOrEqual(0.1);
  await store.forget('game');
});

it('works for every range, and with nothing stored', async () => {
  for (const range of ['24h', '7d', '30d'] as const) near((await store.everything(range)).totals.requests, 65 * 160 + 5 * 120, 0.05);
  await store.forget('busy');
  await store.forget('calm');
  const { totals, projects, cpu } = await store.everything('1h');
  expect(totals).toEqual({ requests: 0, errorPercent: null, p95: null, memory: null, memoryLimit: null });
  expect(projects.size).toBe(0);
  expect(cpu.every((p) => p.value === null)).toBe(true);
});
