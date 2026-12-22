import { InputError } from './errors.ts';

export type EnvVars = Record<string, string>;

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Set by Levi for every app; a project cannot change where its server listens. */
const RESERVED = new Set(['PORT', 'HOSTNAME']);

export function assertEnvName(name: string): void {
  if (!NAME.test(name)) throw new InputError(`Invalid environment variable name: ${JSON.stringify(name)}`);
  if (RESERVED.has(name)) throw new InputError(`${name} is set by Levi and cannot be changed`);
}

/** One word for `sh`, with every character literal, newlines included. */
export const shellQuote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** A file that `sh` can source. */
export function toShellExports(env: EnvVars): string {
  return Object.entries(env)
    .map(([name, value]) => {
      assertEnvName(name);
      return `export ${name}=${shellQuote(value)}\n`;
    })
    .join('');
}
