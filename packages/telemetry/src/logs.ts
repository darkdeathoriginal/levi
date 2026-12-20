export interface LogLine {
  /** With nanoseconds and always the same length, so that times can be compared as text. */
  time: string;
  deployment: string;
  stream: 'stdout' | 'stderr';
  message: string;
}

export interface LogFilter {
  project: string;
  deployment?: string;
  /** Text to find anywhere in a line, in any case. */
  search?: string;
  /** Only what the app wrote to its error output. */
  errorsOnly?: boolean;
  before?: string;
  after?: string;
}

const TIMEOUT_MS = 15_000;
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/;
export const isLogTime = (text: string) => TIME.test(text);

/** "…:05.12Z" becomes "…:05.120000000Z". */
export function fixedTime(time: string): string {
  if (!isLogTime(time)) throw new Error(`Not a log time: ${JSON.stringify(time)}`);
  const [seconds, fraction = ''] = time.slice(0, -1).split('.');
  return `${seconds}.${fraction.padEnd(9, '0')}Z`;
}

/** The same moment, some seconds earlier. */
export function earlier(time: string, seconds: number): string {
  const fixed = fixedTime(time);
  const base = new Date(`${fixed.slice(0, 19)}Z`).getTime() - seconds * 1000;
  return new Date(base).toISOString().slice(0, 19) + fixed.slice(19);
}

function id(value: string): string {
  if (!/^[a-z0-9-]{1,64}$/.test(value)) throw new Error(`Not an id: ${JSON.stringify(value)}`);
  return JSON.stringify(value);
}

/** A filter in LogsQL. What people type only ever becomes one quoted pattern. */
export function logQuery(filter: LogFilter): string {
  const stream = [`project=${id(filter.project)}`, ...(filter.deployment ? [`deployment=${id(filter.deployment)}`] : [])];
  const parts = [`{${stream.join(',')}}`];
  if (filter.errorsOnly) parts.push('stream:=stderr');
  if (filter.before) parts.push(`_time:<${fixedTime(filter.before)}`);
  if (filter.after) parts.push(`_time:>${fixedTime(filter.after)}`);
  if (filter.search) parts.push(`_msg:~${JSON.stringify(`(?i)${filter.search.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}`)}`);
  return parts.join(' ');
}

/** VictoriaLogs. */
export class LogStore {
  readonly #url: string;

  constructor(url: string) {
    this.#url = url;
  }

  async #post(path: string, body: string | URLSearchParams): Promise<string> {
    const response = await fetch(this.#url + path, { method: 'POST', body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await response.text();
    if (!response.ok) throw new Error(`The log store answered ${response.status}: ${text.slice(0, 200)}`);
    return text;
  }

  async #query(query: string): Promise<Record<string, string>[]> {
    const text = await this.#post('/select/logsql/query', new URLSearchParams({ query, timeout: '10s' }));
    return text.split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, string>);
  }

  async insert(project: string, lines: LogLine[]): Promise<void> {
    const options = new URLSearchParams({ _stream_fields: 'project,deployment', _time_field: 'time', _msg_field: 'message' });
    await this.#post(`/insert/jsonline?${options}`, lines.map((line) => JSON.stringify({ ...line, project })).join('\n'));
  }

  /** The newest lines that match, or the oldest after a point, in order of time. */
  async search(filter: LogFilter, limit: number): Promise<LogLine[]> {
    const newest = !filter.after;
    const rows = await this.#query(`${logQuery(filter)} | sort by (_time${newest ? ' desc' : ''}) limit ${Math.trunc(limit)}`);
    const lines = rows.map((r) => ({
      time: fixedTime(r._time!),
      deployment: r.deployment ?? '',
      stream: r.stream === 'stderr' ? ('stderr' as const) : ('stdout' as const),
      message: r._msg ?? '',
    }));
    return newest ? lines.reverse() : lines;
  }

  /** When the last stored line of a deployment was written. */
  async lastTime(project: string, deployment: string): Promise<string | undefined> {
    const [row] = await this.#query(`${logQuery({ project, deployment })} | stats max(_time) last`);
    return row?.last && isLogTime(row.last) ? fixedTime(row.last) : undefined;
  }

  async forget(project: string): Promise<void> {
    await this.#post('/delete/run_task', new URLSearchParams({ filter: logQuery({ project }) }));
  }
}
