import { type Db, removeOldVisits, type ServerAlert, updateAlerts } from '@levi/db';
import { readdir, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { type Builder, clearBuildCache } from './build.ts';
import type { Config } from './config.ts';
import type { Containers } from './containers.ts';

const HOUR = 3_600_000;
/** Backups are nightly, so this allows for one that runs late. */
const MAX_BACKUP_AGE = 36 * HOUR;
const CLEAR_EVERY = 6 * HOUR;

/** How full the disk is, counted like "df". The work folder is on the same disk as Docker's data. */
export async function diskUsedPercent(config: Config): Promise<number> {
  const { blocks, bfree, bavail } = await statfs(config.workDir);
  const used = blocks - bfree;
  return Math.ceil((used / (used + bavail)) * 100);
}

export class ServerHealth {
  readonly #config: Config;
  readonly #db: Db;
  readonly #containers: Containers;
  readonly #builder: Builder;
  readonly #signal: AbortSignal;
  #clearedAt = 0;

  constructor(config: Config, db: Db, containers: Containers, builder: Builder, signal: AbortSignal) {
    this.#config = config;
    this.#db = db;
    this.#containers = containers;
    this.#builder = builder;
    this.#signal = signal;
  }

  async check(): Promise<void> {
    await this.#containers.removeUntagged();
    await removeOldVisits(this.#db, this.#config.analyticsDays);
    const alerts = [await this.#disk(), await this.#backup(), await this.#offsite()].filter((a) => a !== undefined);
    const { added, solved } = await updateAlerts(this.#db, alerts);
    for (const alert of added) await this.#announce(`Levi: ${alert.message}`);
    for (const alert of solved) await this.#announce(`Levi: solved. It was: ${alert.message}`);
  }

  async #disk(): Promise<ServerAlert | undefined> {
    const { diskWarnPercent, diskStopPercent } = this.#config;
    let used = await diskUsedPercent(this.#config);
    if (used >= diskWarnPercent && Date.now() - this.#clearedAt > CLEAR_EVERY) {
      this.#clearedAt = Date.now();
      console.log(`The disk is ${used}% full; clearing build caches`);
      await this.#builder.use(this.#signal, () => clearBuildCache(this.#signal)).catch((error: Error) => console.error('Clearing build caches failed:', error.message));
      used = await diskUsedPercent(this.#config);
    }
    if (used < diskWarnPercent) return undefined;
    const effect = used >= diskStopPercent ? 'New builds are stopped until there is room.' : `Builds stop at ${diskStopPercent}%.`;
    return { id: 'disk', message: `The server's disk is ${used}% full. ${effect}` };
  }

  async #backup(): Promise<ServerAlert | undefined> {
    const { backupDir } = this.#config;
    if (!backupDir) return undefined;
    let newest = 0;
    for (const name of await readdir(backupDir)) {
      if (name.endsWith('.dump')) newest = Math.max(newest, (await stat(path.join(backupDir, name))).mtimeMs);
    }
    if (Date.now() - newest < MAX_BACKUP_AGE) return undefined;
    const last = newest ? `The last one is from ${new Date(newest).toISOString().slice(0, 10)}.` : 'There is none yet.';
    return { id: 'backup', message: `The nightly database backup is missing. ${last} Run "levi backup" on the server to see why.` };
  }

  /** The server marks each copy that worked. Without a mark, nobody asked for copies. */
  async #offsite(): Promise<ServerAlert | undefined> {
    const { backupDir } = this.#config;
    const mark = backupDir && (await stat(path.join(backupDir, '.offsite')).catch(() => undefined));
    if (!mark || Date.now() - mark.mtimeMs < MAX_BACKUP_AGE) return undefined;
    const last = mark.mtime.toISOString().slice(0, 10);
    return { id: 'offsite', message: `Backups have not been copied off the server since ${last}. Run "levi offsite copy" on the server to see why.` };
  }

  async #announce(message: string): Promise<void> {
    console.warn(message);
    if (!this.#config.alertUrl) return;
    try {
      const response = await fetch(this.#config.alertUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: message, content: message }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`status ${response.status}`);
    } catch (error) {
      // The address can contain a secret, so it is not part of the message.
      console.error('The alert could not be sent:', (error as Error).message);
    }
  }
}
