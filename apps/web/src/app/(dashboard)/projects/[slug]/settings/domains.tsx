import { productionHost, slugOfHost } from '@levi/core';
import type { Domain, Project } from '@levi/db';
import { ActionButton } from '../../../../../components/action-button.tsx';
import { server } from '../../../../../lib/server.ts';
import { removeDomainAction } from '../../../../actions.ts';
import { DomainForm } from './forms.tsx';

function DomainState({ domain: { connectedAt, problem } }: { domain: Domain }) {
  const [color, label] = problem
    ? connectedAt
      ? ['bg-bad', 'Has a problem']
      : ['bg-wait', 'Not connected yet']
    : connectedAt
      ? ['bg-good', 'Connected']
      : ['bg-wait motion-safe:animate-pulse', 'Checking…'];
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${color}`} />
      {label}
    </span>
  );
}

const Code = ({ children }: { children: string }) => <code className="font-mono text-[13px] break-all text-ink">{children}</code>;

/** What to do so that a name leads here. It depends on how this server is reached. */
function Steps({ host }: { host: string }) {
  const { domain, dashboardUrl, tunnelPort } = server();
  const dashboard = new URL(dashboardUrl).hostname;
  if (slugOfHost(host, domain)) {
    return (
      <p>
        Names under <Code>{domain}</Code> lead to Levi by themselves. If this one has its own DNS record{tunnelPort && ' or its own rule in the tunnel'}, remove that.
      </p>
    );
  }
  if (!tunnelPort) {
    return (
      <p>
        At the DNS provider of this name, create an A record for <Code>{host}</Code> with the same IP address as <Code>{dashboard}</Code>. Remove other A, AAAA
        or CNAME records of this name. Levi then gets the certificate by itself.
      </p>
    );
  }
  return (
    <ol className="grid list-decimal gap-2 pl-5">
      <li>
        At Cloudflare, create a proxied CNAME record for <Code>{host}</Code> with the same target as the one of <Code>{dashboard}</Code>, which ends in{' '}
        <Code>.cfargotunnel.com</Code>. It replaces other A, AAAA or CNAME records of this name.
      </li>
      <li>
        In the tunnel&apos;s settings on the server, add this above the last rule, then restart the tunnel. If the name has a rule already, change its service.
        <pre className="mt-1 overflow-x-auto rounded-md bg-hover px-3 py-2 font-mono text-[13px] text-ink">{`- hostname: ${host}\n  service: http://localhost:${tunnelPort}`}</pre>
      </li>
    </ol>
  );
}

export function Domains({ project, domains }: { project: Project; domains: Domain[] }) {
  const { domain, appUrl } = server();
  return (
    <section aria-labelledby="domains">
      <h2 id="domains" className="text-base font-semibold">Domains</h2>
      <p className="mt-1 mb-3 text-sm text-muted">
        The live version is always at <span className="break-all">{productionHost(project.slug, domain)}</span>. Here you can add addresses of your own.
      </p>
      <div className="panel">
        <DomainForm slug={project.slug} />
        {domains.length > 0 && (
          <ul>
            {domains.map((d) => (
              <li key={d.host} className="ruled grid gap-2 p-5 text-sm">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <a href={appUrl(d.host)} target="_blank" rel="noreferrer" className="min-w-0 flex-1 basis-48 font-medium break-all hover:underline">
                    {d.host}
                  </a>
                  <DomainState domain={d} />
                  <ActionButton action={removeDomainAction.bind(null, project.slug, d.host)} className="text-sm text-bad hover:underline" label={`Remove ${d.host}`}>
                    Remove
                  </ActionButton>
                </div>
                {d.problem && <p>{d.problem}</p>}
                {!d.connectedAt && (
                  <div className="text-muted">
                    <Steps host={d.host} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
