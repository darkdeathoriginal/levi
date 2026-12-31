import { describe, expect, it } from 'vitest';
import { buildError } from '../src/build-log.ts';
import { isNetworkProblem, NetworkProblem, retryNetwork } from '../src/network.ts';

/** What `docker buildx build` prints at the end when a command fails. */
const failedStep = (command: string, output: string) => `#12 ERROR: process "sh -c ${command}" did not complete successfully: exit code: 1
------
 > [build  8/11] RUN ["sh","-c","${command}"]:
${output}
------
Dockerfile:12
--------------------
  10 |     RUN ["sh","-c","unset NODE_ENV\\nnpm ci"]
  12 | >>> RUN ["sh","-c","export NODE_OPTIONS=x\\nnpm run build"]
--------------------
ERROR: failed to build: failed to solve: process "sh -c ${command}" did not complete successfully: exit code: 1`;
const INSTALL = 'set -e\\n. /run/secrets/env\\nunset NODE_ENV\\nnpm ci';
const BUILD = 'set -e\\n. /run/secrets/env\\nexport NODE_OPTIONS=\\"${NODE_OPTIONS:---max-old-space-size=3072}\\"\\nnpm run build';

describe('network problems', () => {
  it.each([
    "fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com",
    "fatal: unable to access 'https://github.com/a/b.git/': Failed to connect to github.com port 443 after 2081 ms: Connection refused",
    "fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 503",
    "fatal: unable to access 'https://github.com/a/b.git/': Recv failure: Connection was reset",
    'error: RPC failed; curl 56 GnuTLS recv error (-9)\nfatal: early EOF',
    'ERROR: failed to solve: node:22-bookworm: failed to resolve source metadata for docker.io/library/node:22-bookworm: failed to do request: Head "https://registry-1.docker.io/v2/": net/http: TLS handshake timeout',
    'ERROR: failed to solve: failed to copy: read tcp 172.17.0.2:41234->104.16.98.215:443: read: connection reset by peer',
    'npm error code ECONNRESET\nnpm error network aborted',
    'npm error 503 Service Unavailable - GET https://registry.npmjs.org/left-pad',
    '[ERR_PNPM_META_FETCH_FAIL] GET https://registry.npmjs.org/left-pad: fetch failed',
    '[ERR_PNPM_FETCH_503] GET https://registry.npmjs.org/left-pad: Service Unavailable - 503',
    'info There appears to be a problem\nerror An unexpected error occurred: "https://registry.yarnpkg.com/a: ESOCKETTIMEDOUT"',
    "E: Failed to fetch http://deb.debian.org/debian/x.deb  Temporary failure resolving 'deb.debian.org'",
    'GitHub answered 502 to POST /app/installations/1/access_tokens: Bad gateway',
  ])('sees one in: %s', (text) => expect(isNetworkProblem(text)).toBe(true));

  it.each([
    'npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/no-such-package-5003',
    "sh: -c: line 1: unexpected EOF while looking for matching `\"'",
    'npm error code ERESOLVE\nnpm error ERESOLVE unable to resolve dependency tree',
    'npm error code EUSAGE\nnpm error `npm ci` can only install packages when your package.json and package-lock.json are in sync',
    "fatal: couldn't find remote ref refs/heads/nope",
    "fatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 403",
    'ERROR: failed to solve: node:99-bookworm: docker.io/library/node:99-bookworm: not found',
    'ERROR: toomanyrequests: You have reached your unauthenticated pull rate limit',
    'src/index.ts(503,5): error TS2304: Cannot find name',
    'GitHub answered 404 to POST /app/installations/1/access_tokens: Not Found',
  ])('sees none in: %s', (text) => expect(isNetworkProblem(text)).toBe(false));

  it('counts when packages are installed, but never in the build command of the app', () => {
    const output = '0.52 npm error code ECONNRESET';
    expect(buildError(failedStep(INSTALL, output), 4096)).toBeInstanceOf(NetworkProblem);
    const own = buildError(failedStep(BUILD, output), 4096);
    expect(own).not.toBeInstanceOf(NetworkProblem);
    expect(own.message).toBe('The build command failed with exit code 1');
    expect(buildError(failedStep(INSTALL, '0.52 npm error code E404'), 4096)).not.toBeInstanceOf(NetworkProblem);
  });
});

describe('trying again', () => {
  const running = new AbortController().signal;
  /** Fails with these errors, one after another, and then works. */
  function flaky(...errors: Error[]) {
    let calls = 0;
    const task = async () => {
      const error = errors[calls++];
      if (error) throw error;
      return 'done';
    };
    return { task, calls: () => calls };
  }
  const offline = () => new NetworkProblem('offline');

  it('goes on after a network problem, and says so in the log', async () => {
    const { task, calls } = flaky(offline(), offline());
    const log: string[] = [];
    expect(await retryNetwork(task, running, (line) => log.push(line), [1, 1])).toBe('done');
    expect(calls()).toBe(3);
    expect(log.filter((line) => line.startsWith('Trying again'))).toHaveLength(2);
    expect(log[1]).toContain('attempt 2 of 3');
  });

  it('gives up after three attempts', async () => {
    const { task, calls } = flaky(offline(), offline(), offline(), offline());
    await expect(retryNetwork(task, running, () => {}, [1, 1])).rejects.toThrow('A download failed 3 times because of a network problem\noffline');
    expect(calls()).toBe(3);
  });

  it('does not repeat other errors', async () => {
    const { task, calls } = flaky(new Error('broken code'));
    await expect(retryNetwork(task, running, () => {}, [1, 1])).rejects.toThrow('broken code');
    expect(calls()).toBe(1);
  });

  it('stops waiting when the deployment is canceled', async () => {
    const job = new AbortController();
    const { task, calls } = flaky(offline());
    const result = retryNetwork(task, job.signal, () => job.abort(new Error('Canceled')), [60_000]);
    await expect(result).rejects.toThrow('Canceled');
    expect(calls()).toBe(1);
  });
});
