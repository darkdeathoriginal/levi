import { expect, it } from 'vitest';
import { buildError } from '../src/build-log.ts';

/** The end of what `docker buildx build` prints when the build command of an app fails. */
const failed = (result: string, output = '', kind = '') => {
  const step = String.raw`process "sh -c set -e\n. /run/secrets/env\nexport NODE_OPTIONS=\"\${NODE_OPTIONS:---max-old-space-size=1815}\"\nnpm run build" did not complete successfully: ${result}`;
  return `#17 ERROR: ${step}
------
 > [build 10/11] RUN --mount=type=secret,id=env ["sh","-c","npm run build"]:
${output}
------
ERROR: failed to build: failed to solve: ${kind}${step}`;
};
const reason = (message: string) => buildError(message, 2421).message;

it('says when a build ran out of memory, and how much it may use', () => {
  const stopped = 'The build ran out of memory and was stopped (limit: 2421 MB)';
  expect(reason(failed('cannot allocate memory', '45.1   Running TypeScript ...\n61.7 Killed', 'ResourceExhausted: '))).toBe(stopped);
  expect(reason(failed('exit code: 137'))).toBe(stopped);
});

it('says when Node reached its own limit first', () => {
  const output = '61.7 FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory\n61.8 Aborted';
  expect(reason(failed('exit code: 134', output))).toContain('Node reached its own limit');
});

it('does not blame the memory for other failures', () => {
  expect(reason(failed('exit code: 1', '9.2 Error: Cannot allocate memory for the texture'))).toBe('The build command failed with exit code 1');
  expect(reason('ERROR: failed to solve: node:99-bookworm: not found')).toBe('failed to solve: node:99-bookworm: not found');
});
