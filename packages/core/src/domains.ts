import { InputError } from './errors.ts';
import { productionHost } from './naming.ts';

/** A name of its own for a project, next to the one that Levi gives it. */
export interface CustomDomain {
  host: string;
  /** When a request for this name first arrived here. Until then, no certificate is asked for. */
  connectedAt: Date | null;
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Reads a name such as "shop.example.com". People also paste addresses, and names with other letters than a-z. */
export function parseDomain(value: string): string {
  const entered = value.trim();
  const wrong = new InputError(`Not a domain name: ${JSON.stringify(entered)}. Enter one such as shop.example.com`);
  if (entered.includes('*')) throw new InputError('Add each name by itself; a domain cannot contain "*"');
  const address = /^https?:\/\//i.test(entered) ? entered : `http://${entered}`;
  if (!URL.canParse(address)) throw wrong;
  const { hostname, port, username, pathname, search, hash } = new URL(address);
  if (port || username || pathname !== '/' || search || hash) throw wrong;
  const host = hostname.replace(/\.$/, '');
  const labels = host.split('.');
  // The last part of a name is never a number. That also leaves out IP addresses.
  if (host.length > 253 || labels.length < 2 || !labels.every((l) => LABEL.test(l)) || /^\d+$/.test(labels.at(-1)!)) throw wrong;
  return host;
}

/** The project name whose own address this is, for a name directly under the domain for apps. */
export function slugOfHost(host: string, appsDomain: string): string | undefined {
  const label = host.endsWith(`.${appsDomain}`) ? host.slice(0, -appsDomain.length - 1) : '';
  return label && !label.includes('.') ? label : undefined;
}

/** The address to show for what is live: the first domain that works, or else the one Levi gives. */
export const liveHost = (slug: string, appsDomain: string, domains: readonly CustomDomain[] = []) =>
  domains.find((d) => d.connectedAt)?.host ?? productionHost(slug, appsDomain);
