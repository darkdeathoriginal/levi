import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export interface ExecOptions {
  cwd?: string;
  signal: AbortSignal;
  timeoutMs: number;
  onLine?: (line: string) => void;
  /** Added to the small environment every child gets. */
  env?: Record<string, string>;
}

const KEEP_LINES = 40;

/** Only what git and docker need. The worker's own secrets never reach a child process. */
const CHILD_ENV = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_NOSYSTEM: '1',
};

/** Runs a program without a shell and returns its stdout. */
export async function exec(command: string, args: string[], options: ExecOptions): Promise<string> {
  const timeout = AbortSignal.timeout(options.timeoutMs);
  const signal = AbortSignal.any([options.signal, timeout]);
  signal.throwIfAborted();

  const child = spawn(command, args, { cwd: options.cwd, env: { ...CHILD_ENV, ...options.env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let forceKill: NodeJS.Timeout | undefined;
  const stop = () => {
    child.kill('SIGTERM');
    forceKill = setTimeout(() => child.kill('SIGKILL'), 5_000);
  };
  signal.addEventListener('abort', stop, { once: true });

  const out: string[] = [];
  const recent: string[] = [];
  createInterface({ input: child.stdout }).on('line', (line) => {
    out.push(line);
    options.onLine?.(line);
  });
  createInterface({ input: child.stderr }).on('line', (line) => {
    recent.push(line);
    if (recent.length > KEEP_LINES) recent.shift();
    options.onLine?.(line);
  });

  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    if (timeout.aborted) throw new Error(`Timed out after ${Math.round(options.timeoutMs / 1000)} seconds`);
    options.signal.throwIfAborted();
    if (code !== 0) throw new Error(recent.join('\n').trim() || `${command} exited with code ${code}`);
    return out.join('\n');
  } finally {
    signal.removeEventListener('abort', stop);
    clearTimeout(forceKill);
  }
}
