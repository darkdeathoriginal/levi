import { appendLog, type Db } from '@levi/db';
import { stripVTControlCharacters } from 'node:util';
import { isNetworkProblem, NetworkProblem } from './network.ts';

const FLUSH_MS = 300;
const MAX_CHARS = 5_000_000;

/** Collects lines and stores them in small batches, in order. */
export class BuildLog {
  readonly #db: Db;
  readonly #deploymentId: string;
  #buffer = '';
  #total = 0;
  #timer: NodeJS.Timeout | undefined;
  #writes: Promise<void> = Promise.resolve();

  constructor(db: Db, deploymentId: string) {
    this.#db = db;
    this.#deploymentId = deploymentId;
  }

  line = (text: string): void => {
    if (this.#total > MAX_CHARS) return;
    // Without colour codes, and without NUL characters, which Postgres text cannot hold.
    const clean = `${stripVTControlCharacters(text).replaceAll('\0', '')}\n`;
    this.#total += clean.length;
    this.#buffer += this.#total > MAX_CHARS ? 'The log is too long; the rest is not shown.\n' : clean;
    this.#timer ??= setTimeout(() => this.#flush(), FLUSH_MS);
  };

  #flush(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const text = this.#buffer;
    this.#buffer = '';
    if (!text) return;
    this.#writes = this.#writes
      .then(() => appendLog(this.#db, this.#deploymentId, text))
      // A lost log line should not fail a deployment.
      .catch((error: Error) => console.error(`Could not store the log of ${this.#deploymentId}:`, error.message));
  }

  async close(): Promise<void> {
    this.#flush();
    await this.#writes;
  }
}

/** Turns BuildKit's plain progress output into what the app's own commands printed. */
export function buildOutputFilter(commands: { install: string; build: string }, write: (line: string) => void) {
  const seen = new Set<string>();
  return (line: string): void => {
    const output = /^#\d+ \d+\.\d+ ?(.*)$/.exec(line);
    if (output) {
      write(output[1]!);
      return;
    }
    const step = /^#(\d+) \[build +\d+\/\d+\] RUN .*id=env/.exec(line);
    if (step && !seen.has(step[1]!)) {
      seen.add(step[1]!);
      write(`$ ${line.includes('/levi-cache') ? commands.install : commands.build}`);
    }
    const cached = /^#(\d+) CACHED$/.exec(line);
    if (cached && seen.has(cached[1]!)) write('(nothing changed, using the cached result)');
  };
}

/** The useful part of a failed `docker buildx build`. */
function describeBuildError(message: string, memoryMb: number): string {
  const code = /did not complete successfully: exit code: (\d+)/.exec(message)?.[1];
  // BuildKit says it in words if any program of the step was stopped, and with the code if it was the step itself.
  if (code === '137' || /did not complete successfully: cannot allocate memory/.test(message)) {
    return `The build ran out of memory and was stopped (limit: ${memoryMb} MB)`;
  }
  if (code && message.includes('JavaScript heap out of memory')) {
    return 'The build ran out of memory: Node reached its own limit, --max-old-space-size';
  }
  if (code) return `The build command failed with exit code ${code}`;
  const last = message.split('\n').findLast((line) => line.startsWith('ERROR:'));
  return last?.replace(/^ERROR:\s*/, '') ?? message;
}

/**
 * The error of a failed `docker buildx build`. The app's own build command never counts as a network problem: it could
 * change something elsewhere, such as a database, and its code may be what cannot be reached.
 */
export function buildError(message: string, memoryMb: number): Error {
  const failed = message.slice(message.lastIndexOf('process "'));
  const isOwnCommand = failed.startsWith('process "') && failed.includes('export NODE_OPTIONS=');
  const description = describeBuildError(message, memoryMb);
  if (isOwnCommand || !isNetworkProblem(message)) return new Error(description);
  return new NetworkProblem(failed.startsWith('process "') ? 'The build log shows what could not be reached' : description);
}
