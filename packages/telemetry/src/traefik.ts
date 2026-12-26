export interface ServiceMetrics {
  /** Requests so far, by the first digit of the status: "2xx", "5xx". */
  requests: Map<string, number>;
  /** Requests so far that took at most this many seconds. Without WebSockets and event streams: they are open for as long as someone looks. */
  buckets: Map<string, number>;
}

const SAMPLE = /^(\w+)\{(.*)\} (\S+)$/;
const LABEL = /(\w+)="((?:[^"\\]|\\.)*)"/g;

/** Sums up what Traefik counted for each deployment. Its service names are "app-<deployment>@file". */
export function readTraefikMetrics(text: string): Map<string, ServiceMetrics> {
  const result = new Map<string, ServiceMetrics>();
  for (const line of text.split('\n')) {
    const [, name, labelText, value] = SAMPLE.exec(line) ?? [];
    if (name !== 'traefik_service_requests_total' && name !== 'traefik_service_request_duration_seconds_bucket') continue;
    const labels = Object.fromEntries([...labelText!.matchAll(LABEL)].map((m) => [m[1], m[2]]));
    if (name === 'traefik_service_request_duration_seconds_bucket' && labels.protocol !== 'http') continue;
    const deployment = /^app-([a-z0-9]+)@file$/.exec(labels.service ?? '')?.[1];
    if (!deployment) continue;
    let service = result.get(deployment);
    if (!service) result.set(deployment, (service = { requests: new Map(), buckets: new Map() }));
    const [map, key] =
      name === 'traefik_service_requests_total' ? [service.requests, `${(labels.code ?? '0')[0]}xx`] : [service.buckets, labels.le ?? '+Inf'];
    map.set(key, (map.get(key) ?? 0) + Number(value));
  }
  return result;
}
