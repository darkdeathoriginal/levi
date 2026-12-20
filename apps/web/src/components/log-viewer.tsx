'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

type Connection = 'connecting' | 'open' | 'lost' | 'ended';

export function LogViewer({ deploymentId }: { deploymentId: string }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [connection, setConnection] = useState<Connection>('connecting');
  const box = useRef<HTMLPreElement>(null);
  const follow = useRef(true);

  useEffect(() => {
    setText('');
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let after = '';
    let state = '';

    const open = () => {
      source = new EventSource(`/api/deployments/${encodeURIComponent(deploymentId)}/log?after=${after}`);
      source.onopen = () => setConnection('open');
      source.onerror = () => {
        setConnection('lost');
        // The browser reconnects after a lost connection, but gives up after an error page, such as the
        // proxy's answer while the dashboard restarts.
        if (source.readyState === EventSource.CLOSED) retry = setTimeout(open, 2_000);
      };
      source.onmessage = (event) => {
        after = event.lastEventId;
        setText((old) => old + (JSON.parse(event.data as string) as string));
      };
      source.addEventListener('state', ({ data }) => {
        if (state && state !== data) router.refresh();
        state = data as string;
      });
      source.addEventListener('end', () => {
        source.close();
        setConnection('ended');
      });
    };
    open();
    return () => {
      clearTimeout(retry);
      source.close();
    };
  }, [deploymentId, router]);

  useEffect(() => {
    const element = box.current;
    if (element && follow.current) element.scrollTop = element.scrollHeight;
  }, [text]);

  return (
    <section className="panel overflow-hidden" aria-label="Build log">
      <div className="flex items-center justify-between border-b border-dashed border-line px-4 py-2 text-sm">
        <h2 className="font-medium">Build log</h2>
        <span role="status" className="text-muted">
          {connection === 'open' ? 'Following' : connection === 'lost' ? 'Connection lost, trying again…' : ''}
        </span>
      </div>
      <pre
        ref={box}
        tabIndex={0}
        onScroll={({ currentTarget: e }) => (follow.current = e.scrollHeight - e.scrollTop - e.clientHeight < 40)}
        className="h-[55vh] overflow-auto px-4 py-3 font-mono text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]"
      >
        {text || <span className="text-muted">{connection === 'ended' ? 'This deployment has no log.' : 'Waiting for the build to start…'}</span>}
      </pre>
    </section>
  );
}
