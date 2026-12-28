import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const scripts = path.resolve(import.meta.dirname, '..');
// On Windows, "bash" may be the one of WSL, which sees other files. Git brings its own.
const bash = process.platform === 'win32' ? path.resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../../bin/bash.exe') : 'bash';

type Answer = number | { status: string; conclusion?: string } | undefined;
const passed = { status: 'completed', conclusion: 'success' };
const running = { status: 'in_progress' };

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

function script(file: string, body: string): void {
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
}

let folder: string;
/** The newest version, which no server has yet. */
let next: string;

/** A server with the real update.sh, one version behind. Backing up, starting and Docker are only pretended. */
beforeAll(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'levi-update-'));
  const source = path.join(folder, 'source');
  const server = path.join(folder, 'server');
  const target = path.join(source, 'infra/server');
  mkdirSync(target, { recursive: true });
  for (const name of ['update.sh', 'common.sh', 'tested.mjs']) copyFileSync(path.join(scripts, name), path.join(target, name));
  chmodSync(path.join(target, 'update.sh'), 0o755);
  script(path.join(target, 'backup.sh'), 'echo BACKUP');
  script(path.join(target, 'start.sh'), 'echo START');
  git(folder, 'init', '--quiet', '--initial-branch=main', 'source');
  git(source, 'add', '.');
  git(source, 'commit', '--quiet', '-m', 'old');
  git(folder, 'clone', '--quiet', source, 'server');
  // Looks like GitHub to update.sh, but Git gets it from the folder.
  git(server, 'config', 'remote.origin.url', 'git@github.com:someone/levi.git');
  git(server, 'config', `url.${source.replaceAll('\\', '/')}.insteadOf`, 'git@github.com:someone/levi.git');
  writeFileSync(path.join(source, 'new.txt'), 'new');
  git(source, 'add', '.');
  git(source, 'commit', '--quiet', '-m', 'new');
  next = git(source, 'rev-parse', 'HEAD');
  mkdirSync(path.join(folder, 'bin'));
  script(path.join(folder, 'bin/docker'), 'while [ "$1" != levi-cli ]; do shift; done; shift; exec node "$@"');
});

afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

/** Runs the update on a new server. GitHub gives these answers, and then repeats the last one. */
async function update(answers: Answer[], args: string[] = [], isNewest = false) {
  const server = mkdtempSync(path.join(folder, 'server-'));
  cpSync(path.join(folder, 'server'), server, { recursive: true });
  if (isNewest) git(server, 'pull', '--quiet');
  const asked: string[] = [];
  const github = createServer((request, response) => {
    const answer = answers[Math.min(asked.push(request.url!), answers.length) - 1];
    response.statusCode = typeof answer === 'number' ? answer : 200;
    response.end(JSON.stringify({ workflow_runs: typeof answer === 'object' ? [{ ...answer, html_url: 'https://github.com/run/1' }] : [] }));
  });
  await new Promise<void>((resolve) => github.listen(0, '127.0.0.1', resolve));
  const env = {
    ...process.env,
    PATH: `${path.join(folder, 'bin')}${path.delimiter}${process.env.PATH}`,
    LEVI_GITHUB_API_URL: `http://127.0.0.1:${(github.address() as AddressInfo).port}`,
    LEVI_UPDATE_POLL_SECONDS: '0.05',
  };
  const { code, output } = await new Promise<{ code: number; output: string }>((resolve) =>
    execFile(bash, ['infra/server/update.sh', ...args], { cwd: server, env }, (error, stdout, stderr) =>
      resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr }),
    ),
  );
  github.close();
  return { code, output, asked, installed: git(server, 'rev-parse', 'HEAD') === next };
}

describe.concurrent('levi update', { timeout: 60_000 }, () => {
  it('installs a version that passed its tests', async () => {
    const { code, output, asked, installed } = await update([passed]);
    expect(output).toMatch(/It passed its tests[^]*BACKUP[^]*START/);
    expect([code, installed]).toEqual([0, true]);
    expect(asked).toEqual([`/repos/someone/levi/actions/workflows/test.yml/runs?head_sha=${next}&event=push&per_page=1`]);
  });

  it.each(['failure', 'cancelled', 'timed_out'])('changes nothing when the tests ended with "%s"', async (conclusion) => {
    const { code, output, installed } = await update([{ status: 'completed', conclusion }]);
    expect(output).toContain(`Its tests did not pass (${conclusion}): https://github.com/run/1`);
    expect(output).toContain('levi update --untested');
    expect(output).not.toMatch(/BACKUP|START/);
    expect([code, installed]).toEqual([1, false]);
  });

  it('waits for tests that have not started or are still running', async () => {
    const { output, asked, installed } = await update([undefined, running, running, passed]);
    expect(output.match(/still running/g)).toHaveLength(1);
    expect(installed).toBe(true);
    expect(asked).toHaveLength(4);
  });

  it.each([undefined, 404])('goes on, but says so, when there are no tests (%s)', async (answer) => {
    const { output, installed } = await update([answer]);
    expect(output).toContain('GitHub shows no tests for it');
    expect(installed).toBe(true);
  });

  it('changes nothing when GitHub does not say', async () => {
    const { code, output, installed } = await update([503]);
    expect(output).toContain('GitHub answers with status 503');
    expect([code, installed]).toEqual([1, false]);
  });

  it('forgives a short problem at GitHub', async () => {
    expect((await update([503, 503, passed])).installed).toBe(true);
  });

  it('installs an untested version when asked to, without asking GitHub', async () => {
    expect(await update([{ status: 'completed', conclusion: 'failure' }], ['--untested'])).toMatchObject({ code: 0, installed: true, asked: [] });
  });

  it('builds the same version again when there is no newer one', async () => {
    const { code, output, asked } = await update([503], [], true);
    expect(output).toMatch(/There is none[^]*START/);
    expect([code, asked]).toEqual([0, []]);
  });

  it('refuses options that it does not know', async () => {
    expect(await update([passed], ['--untestd'])).toMatchObject({ code: 1, installed: false });
  });
});
