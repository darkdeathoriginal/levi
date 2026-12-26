import { describe, expect, it } from 'vitest';
import { DockerLogParser, dockerSince, earlier, fixedTime, logQuery, readTraefikMetrics, toPrometheusText } from '../src/index.ts';

const frame = (kind: 1 | 2, text: string) => {
  const body = Buffer.from(text);
  const head = Buffer.alloc(8);
  head[0] = kind;
  head.writeUInt32BE(body.length, 4);
  return Buffer.concat([head, body]);
};
const T = '2026-01-02T03:04:05.000000001Z';

describe('reading Docker output', () => {
  it('gives the same lines however the data is cut', () => {
    const data = Buffer.concat([frame(1, `${T} hello ünï\n`), frame(2, `${T} Error: boom\n`), frame(1, `${T} last\n`)]);
    const whole = new DockerLogParser().push(data);
    expect(whole).toEqual([
      { time: T, stream: 'stdout', message: 'hello ünï' },
      { time: T, stream: 'stderr', message: 'Error: boom' },
      { time: T, stream: 'stdout', message: 'last' },
    ]);
    for (const size of [1, 3, 7, 20]) {
      const parser = new DockerLogParser();
      const lines = [];
      for (let at = 0; at < data.length; at += size) lines.push(...parser.push(data.subarray(at, at + size)));
      expect(lines).toEqual(whole);
    }
  });

  it('joins a long line that comes in pieces, and keeps the streams apart', () => {
    const later = '2026-01-02T03:04:05.000000009Z';
    const parser = new DockerLogParser();
    expect(parser.push(Buffer.concat([frame(1, `${T} {"a":`), frame(2, `${T} other\n`), frame(1, `${later} 1}\n`)]))).toEqual([
      { time: T, stream: 'stderr', message: 'other' },
      { time: T, stream: 'stdout', message: '{"a":1}' },
    ]);
  });

  it('skips empty lines and ends a line that never ends', () => {
    const parser = new DockerLogParser();
    expect(parser.push(frame(1, `${T} \n`))).toEqual([]);
    const [line] = parser.push(Buffer.concat(Array.from({ length: 5 }, () => frame(1, `${T} ${'x'.repeat(16_000)}`))));
    expect(line!.message.length).toBe(64_000);
  });
});

describe('times', () => {
  it('keep their nanoseconds', () => {
    expect(fixedTime('2026-01-02T03:04:05.12Z')).toBe('2026-01-02T03:04:05.120000000Z');
    expect(fixedTime('2026-01-02T03:04:05Z')).toBe('2026-01-02T03:04:05.000000000Z');
    expect(earlier('2026-01-02T00:00:05.123456789Z', 10)).toBe('2026-01-01T23:59:55.123456789Z');
    expect(dockerSince('2026-01-02T03:04:05.000000001Z')).toBe('1767323045.000000001');
    expect(() => fixedTime('now')).toThrow();
  });
});

describe('log queries', () => {
  const project = '00000000-0000-4000-8000-000000000000';

  it('combine the filters', () => {
    expect(logQuery({ project, deployment: 'abc12345', errorsOnly: true, before: T, search: 'boom' })).toBe(
      `{project="${project}",deployment="abc12345"} stream:=stderr _time:<${T} _msg:~"(?i)boom"`,
    );
  });

  it('never let the search text out of its quotes', () => {
    for (const search of ['" or *', '\\" | delete', 'a\\', '`x`', '(?-i)[a', '\n} {project="x"}']) {
      const query = logQuery({ project, search });
      const pattern = query.slice(query.indexOf('_msg:~') + 6);
      const text = (JSON.parse(pattern) as string).slice(4);
      expect(new RegExp(`^${text}$`).test(search), search).toBe(true);
    }
  });

  it('refuse ids that are not ids', () => {
    expect(() => logQuery({ project: 'x"} or {project="y' })).toThrow();
    expect(() => logQuery({ project, before: 'now | delete' })).toThrow();
  });
});

it('adds up what Traefik counted for each deployment', () => {
  const metrics = readTraefikMetrics(`# HELP traefik_service_requests_total x
traefik_service_requests_total{code="200",method="GET",protocol="http",service="app-abc12345@file"} 5
traefik_service_requests_total{code="204",method="POST",protocol="http",service="app-abc12345@file"} 2
traefik_service_requests_total{code="502",method="GET",protocol="http",service="app-abc12345@file"} 1
traefik_service_requests_total{code="200",method="GET",protocol="http",service="levi-dashboard@file"} 99
traefik_service_request_duration_seconds_bucket{code="200",method="GET",protocol="http",service="app-abc12345@file",le="0.1"} 4
traefik_service_request_duration_seconds_bucket{code="502",method="GET",protocol="http",service="app-abc12345@file",le="0.1"} 1
traefik_service_request_duration_seconds_bucket{code="200",method="GET",protocol="http",service="app-abc12345@file",le="+Inf"} 1e+01
traefik_service_requests_total{code="0",method="GET",protocol="websocket",service="app-abc12345@file"} 3
traefik_service_request_duration_seconds_bucket{code="0",method="GET",protocol="websocket",service="app-abc12345@file",le="0.1"} 0
traefik_service_request_duration_seconds_bucket{code="0",method="GET",protocol="websocket",service="app-abc12345@file",le="+Inf"} 3
traefik_service_request_duration_seconds_bucket{code="200",method="GET",protocol="sse",service="app-abc12345@file",le="+Inf"} 2
go_goroutines 12`);
  expect([...metrics.keys()]).toEqual(['abc12345']);
  expect(Object.fromEntries(metrics.get('abc12345')!.requests)).toEqual({ '0xx': 3, '2xx': 7, '5xx': 1 });
  // Connections that stay open are requests, but say nothing about how fast the app answers.
  expect(Object.fromEntries(metrics.get('abc12345')!.buckets)).toEqual({ '0.1': 5, '+Inf': 10 });
});

it('writes samples as Prometheus text', () => {
  expect(toPrometheusText([{ name: 'a', labels: { x: 'q"\\\n' }, value: 1.5 }])).toBe('a{x="q\\"\\\\\\n"} 1.5\n');
});
