import { duration } from '@levi/core';
import { type Db, removeOldVisits, type ServerAlert, type SolvedAlert, updateAlerts } from '@levi/db';
import { readdir, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { type Builder, clearBuildCache } from './build.ts';
import type { Config } from './config.ts';
import type { Containers } from './containers.ts';
import type { Notifier } from './notifier.ts';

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

export function announce(notifier: Notifier, added: ServerAlert[], solved: SolvedAlert[]): void {
  for (const { message, link } of added) notifier.send(`Levi: ${message}${link ? `. ${link}` : ''}`);
  for (const { message, since } of solved) notifier.send(`Levi: solved after ${duration(Date.now() - since.getTime())}. It was: ${message}`);
}

export class ServerHealth {
  readonly #config: Config;
  readonly #db: Db;
  readonly #containers: Containers;
  readonly #builder: Builder;
  readonly #notifier: Notifier;
  readonly #signal: AbortSignal;
  #clearedAt = 0;

  constructor(config: Config, db: Db, containers: Containers, builder: Builder, notifier: Notifier, signal: AbortSignal) {
    this.#config = config;
    this.#db = db;
    this.#containers = containers;
    this.#builder = builder;
    this.#notifier = notifier;
    this.#signal = signal;
  }

  async check(): Promise<void> {
    await this.#containers.removeUntagged();
    await removeOldVisits(this.#db, this.#config.analyticsDays);
    const alerts = [await this.#disk(), await this.#backup(), await this.#offsite()].filter((a) => a !== undefined);
    const { added, solved } = await updateAlerts(this.#db, alerts, (id) => ['disk', 'backup', 'offsite'].includes(id));
    announce(this.#notifier, added, solved);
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
}
