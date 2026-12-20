'use client';

import type { LogLine } from '@levi/telemetry';
import { useEffect, useMemo, useRef, useState } from 'react';

interface Filter {
  deployment: string;
  search: string;
  errors: boolean;
}
interface Props {
  slug: string;
  start: Filter;
  deployments: { id: string; name: string }[];
}

/** More than this makes the page slow. The oldest lines are dropped; they can be loaded again. */
const MAX_LINES = 5_000;
const keyOf = (line: LogLine) => `${line.time} ${line.deployment} ${line.message}`;

function merge(old: LogLine[], added: LogLine[]): LogLine[] {
  const known = new Set(old.map(keyOf));
  const fresh = added.filter((line) => !known.has(keyOf(line)));
  if (!fresh.length) return old;
  return [...old, ...fresh].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

function query(filter: Filter, extra: Record<string, string> = {}): string {
  return new URLSearchParams({
    ...(filter.deployment ? { deployment: filter.deployment } : {}),
    ...(filter.search ? { search: filter.search } : {}),
    ...(filter.errors ? { errors: '1' } : {}),
    ...extra,
  }).toString();
}

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const full = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

export function LogExplorer({ slug, start, deployments }: Props) {
  const [filter, setFilter] = useState(start);
  const [typed, setTyped] = useState(start.search);
  const [live, setLive] = useState(true);
  const [lines, setLines] = useState<LogLine[]>([]);
  const [more, setMore] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [connected, setConnected] = useState(false);
  const box = useRef<HTMLOListElement>(null);
  const follow = useRef(true);
  const base = `/api/projects/${encodeURIComponent(slug)}/logs`;

  // Search while typing, but not for every letter.
  useEffect(() => {
    const timer = setTimeout(() => setFilter((f) => (f.search === typed ? f : { ...f, search: typed })), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  // The first page. The address keeps the filter, so it can be shared and reloaded.
  useEffect(() => {
    const stop = new AbortController();
    const search = query(filter);
    window.history.replaceState(null, '', search ? `?${search}` : window.location.pathname);
    setState('loading');
    follow.current = true;
    fetch(`${base}?${search}`, { signal: stop.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const page = (await response.json()) as { lines: LogLine[]; more: boolean };
        setLines(page.lines);
        setMore(page.more);
        setState('ready');
      })
      .catch(() => {
        if (!stop.signal.aborted) setState('failed');
      });
    return () => stop.abort();
  }, [base, filter]);

  const newest = useRef<string | undefined>(undefined);
  newest.current = lines.at(-1)?.time;
  const hasOlder = useRef(false);
  hasOlder.current = more;
  useEffect(() => {
    if (!live || state !== 'ready') return;
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      source = new EventSource(`${base}/live?${query(filter, newest.current ? { after: newest.current } : {})}`);
      source.onopen = () => setConnected(true);
      source.onmessage = (event) => {
        const added = JSON.parse(event.data as string) as LogLine[];
        setLines((old) => {
          // The stream looks back a little. Lines from before this page wait for "Load older lines".
          const start = hasOlder.current ? (old[0]?.time ?? '') : '';
          const all = merge(old, added.filter((line) => line.time >= start));
          // Someone who reads older lines should not have them pulled away.
          return follow.current && all.length > MAX_LINES ? all.slice(-MAX_LINES) : all;
        });
      };
      source.onerror = () => {
        setConnected(false);
        // Open a new one: it then starts after the newest line this page has.
        source.close();
        retry = setTimeout(open, 2_000);
      };
    };
    open();
    return () => {
      clearTimeout(retry);
      source.close();
      setConnected(false);
    };
  }, [base, filter, live, state]);

  useEffect(() => {
    const element = box.current;
    if (element && follow.current) element.scrollTop = element.scrollHeight;
  }, [lines]);

  async function loadOlder() {
    const element = box.current;
    const oldest = lines[0]?.time;
    if (!element || !oldest) return;
    const response = await fetch(`${base}?${query(filter, { before: oldest })}`).catch(() => undefined);
    if (!response?.ok) return setState('failed');
    const page = (await response.json()) as { lines: LogLine[]; more: boolean };
    follow.current = false;
    const fromEnd = element.scrollHeight - element.scrollTop;
    setLines((old) => merge(old, page.lines));
    setMore(page.more);
    // Keep the line that was being read in its place.
    requestAnimationFrame(() => (element.scrollTop = element.scrollHeight - fromEnd));
  }

  const showDeployment = useMemo(() => !filter.deployment && new Set(lines.map((l) => l.deployment)).size > 1, [filter.deployment, lines]);

  return (
    <section aria-label="App logs">
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <input
          type="search"
          className="input min-w-52 flex-1 font-mono"
          aria-label="Search the logs"
          placeholder="Search the logs"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          spellCheck={false}
        />
        <select
          className="input w-auto max-w-72"
          aria-label="Deployment"
          value={filter.deployment}
          onChange={(e) => setFilter((f) => ({ ...f, deployment: e.target.value }))}
        >
          <option value="">All deployments</option>
          {filter.deployment && !deployments.some((d) => d.id === filter.deployment) && (
            <option value={filter.deployment}>{filter.deployment}</option>
          )}
          {deployments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            className="accent-denim"
            checked={filter.errors}
            onChange={(e) => setFilter((f) => ({ ...f, errors: e.target.checked }))}
          />
          Errors only
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" className="accent-denim" checked={live} onChange={(e) => setLive(e.target.checked)} />
          Live
        </label>
      </div>
      <div className="panel overflow-hidden">
        <p role="status" className="border-b border-dashed border-line px-4 py-2 text-[13px] text-muted">
          {state === 'loading'
            ? 'Loading…'
            : state === 'failed'
              ? 'The logs cannot be loaded right now.'
              : `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}${live ? (connected ? ', following new ones' : ', connecting…') : ''}`}
        </p>
        <ol
          ref={box}
          tabIndex={0}
          aria-label="Log lines"
          onScroll={({ currentTarget: e }) => (follow.current = e.scrollHeight - e.scrollTop - e.clientHeight < 40)}
          className={`h-[65vh] overflow-auto py-2 font-mono text-[13px] leading-relaxed ${state === 'loading' ? 'opacity-60' : ''}`}
        >
          {/* At the maximum, older lines were dropped from this page. */}
          {((more && lines.length > 0) || lines.length === MAX_LINES) && (
            <li className="px-4 pb-2">
              <button type="button" className="link font-sans" onClick={loadOlder}>
                Load older lines
              </button>
            </li>
          )}
          {state === 'ready' && lines.length === 0 && (
            <li className="px-4 font-sans text-muted">
              {filter.search || filter.errors || filter.deployment ? 'Nothing matches.' : 'The app has not printed anything yet.'}
            </li>
          )}
          {lines.map((line) => (
            <li
              key={keyOf(line)}
              className={`flex gap-3 border-l-2 px-3.5 hover:bg-page ${line.stream === 'stderr' ? 'border-bad' : 'border-transparent'}`}
            >
              <time dateTime={line.time} title={full.format(new Date(line.time))} className="shrink-0 text-muted select-none">
                {clock.format(new Date(line.time))}
              </time>
              {showDeployment && <span className="shrink-0 text-muted select-none">{line.deployment}</span>}
              {line.stream === 'stderr' && <span className="sr-only">Error output:</span>}
              <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{line.message}</span>
            </li>
          ))}
        </ol>
      </div>
      <p className="mt-2 text-[13px] text-muted">
        Lines marked in red come from the app&apos;s error output. What an app prints is kept for a few days.
      </p>
    </section>
  );
}
