import type Docker from 'dockerode';
import { hostname } from 'node:os';

const LABEL = 'levi.managed';
const DEPLOYMENT_LABEL = 'levi.deployment';
const isMissing = (error: unknown) => (error as { statusCode?: number }).statusCode === 404;

/**
 * Sorts after Levi's other networks. Docker publishes the ports of Traefik through the first of its networks, and
 * these come and go.
 */
const networkName = (deploymentId: string) => `levi_net_${deploymentId}`;

/** Docker's own ranges are big and there are about 30 of them. An app needs three addresses. */
const SIZE = 16;
const RANGES = 65_536 / SIZE;
const subnet = (base: string, index: number) => `${base}.${Math.floor((index * SIZE) / 256)}.${(index * SIZE) % 256}/28`;

/**
 * Every app has a network of its own, which it shares with Traefik only. So one that was taken over cannot reach
 * the others, and cannot get past the password of a preview.
 */
export class AppNetworks {
  readonly #docker: Docker;
  /** The first two numbers of the addresses. */
  readonly #base: string;
  #project: Promise<string> | undefined;

  constructor(docker: Docker, base: string) {
    this.#docker = docker;
    this.#base = base;
  }

  async #list() {
    return this.#docker.listNetworks({ filters: { label: [`${LABEL}=1`, DEPLOYMENT_LABEL] } });
  }

  async #proxies() {
    // The worker and Traefik belong to the same Compose project.
    this.#project ??= this.#docker.getContainer(hostname()).inspect().then((c) => c.Config.Labels['com.docker.compose.project']!);
    this.#project.catch(() => (this.#project = undefined));
    const label = [`com.docker.compose.project=${await this.#project}`, 'com.docker.compose.service=traefik'];
    return this.#docker.listContainers({ filters: { label } });
  }

  /** Makes the network of an app, with Traefik in it, and gives its name. */
  async prepare(deploymentId: string): Promise<string> {
    const name = networkName(deploymentId);
    const existing = await this.#list();
    if (!existing.some((n) => n.Name === name)) await this.#create(deploymentId, new Set(existing.flatMap((n) => n.IPAM?.Config?.map((c) => c.Subnet) ?? [])));
    await this.connectProxy([name]);
    return name;
  }

  async #create(deploymentId: string, taken: Set<string | undefined>): Promise<void> {
    for (let index = 0; index < RANGES; index++) {
      const range = subnet(this.#base, index);
      if (taken.has(range)) continue;
      try {
        await this.#docker.createNetwork({
          Name: networkName(deploymentId),
          Driver: 'bridge',
          IPAM: { Config: [{ Subnet: range }] },
          Labels: { [LABEL]: '1', [DEPLOYMENT_LABEL]: deploymentId },
        });
        return;
      } catch (error) {
        // Another build took it a moment ago, or something else on this server uses these addresses.
        if (!/overlap/i.test((error as Error).message)) throw error;
      }
    }
    throw new Error(`There is no free network for the app in ${this.#base}.0.0/16`);
  }

  /** Puts Traefik into these networks, or into all of them. It loses them when it is made anew, for example at an update. */
  async connectProxy(names?: string[]): Promise<void> {
    const wanted = names ?? (await this.#list()).map((n) => n.Name);
    for (const proxy of await this.#proxies()) {
      for (const name of wanted) {
        if (proxy.NetworkSettings.Networks[name]) continue;
        await this.#docker.getNetwork(name).connect({ Container: proxy.Id }).catch((error: Error) => {
          // It was removed meanwhile, or someone was faster.
          if (!isMissing(error) && !/already exists/i.test(error.message)) throw error;
        });
      }
    }
  }

  async remove(deploymentId: string): Promise<void> {
    const network = this.#docker.getNetwork(networkName(deploymentId));
    try {
      const { Containers = {} } = (await network.inspect()) as { Containers?: Record<string, unknown> };
      const proxies = new Set((await this.#proxies()).map((p) => p.Id));
      // Still in use by the app.
      if (Object.keys(Containers).some((id) => !proxies.has(id))) return;
      for (const id of Object.keys(Containers)) await network.disconnect({ Container: id, Force: true });
      await network.remove();
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }

  /** Removes what an interrupted deployment left behind. */
  async removeUnused(inUse: Set<string>): Promise<void> {
    for (const network of await this.#list()) {
      const id = network.Labels?.[DEPLOYMENT_LABEL];
      if (id && !inUse.has(id)) await this.remove(id);
    }
  }
}

export const isIsolated = (deploymentId: string, networks: string[]) => networks.length === 1 && networks[0] === networkName(deploymentId);
