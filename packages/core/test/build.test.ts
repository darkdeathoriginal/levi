import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  assertBranch,
  assertForkBranch,
  assertProjectSlug,
  assertRepoUrl,
  decrypt,
  detectBuild,
  encrypt,
  githubRepo,
  normalizeRootDir,
  parseFolders,
  parseMasterKey,
  type ProjectSettings,
  renderDockerfile,
  shellQuote,
  toShellExports,
} from '../src/index.ts';

const settings = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  rootDir: '',
  installCommand: null,
  buildCommand: null,
  outputDir: null,
  startCommand: null,
  nodeVersion: null,
  ...over,
});
const repo = (files: Record<string, unknown>) => {
  const text = new Map(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  return { read: (p: string) => text.get(p), exists: (p: string) => text.has(p) };
};
const next = { scripts: { build: 'next build' }, dependencies: { next: '16.0.0', vite: '8.0.0' } };

describe('detection', () => {
  it('recognises each framework', () => {
    expect(detectBuild(repo({ 'package.json': next }), settings()).framework).toBe('next');
    expect(detectBuild(repo({ 'package.json': { devDependencies: { vite: '8' } } }), settings())).toMatchObject({
      framework: 'vite',
      buildCommand: 'npx vite build',
      outputDir: 'dist',
    });
    expect(detectBuild(repo({ 'package.json': { dependencies: { 'react-scripts': '5' } } }), settings())).toMatchObject({
      framework: 'cra',
      outputDir: 'build',
    });
  });

  it.each([
    ['package-lock.json', '{}', 'npm ci', []],
    ['pnpm-lock.yaml', "lockfileVersion: '9.0'", 'pnpm install --frozen-lockfile', ['pnpm@9']],
    ['pnpm-lock.yaml', "lockfileVersion: '6.0'", 'pnpm install --frozen-lockfile', ['pnpm@8']],
    ['pnpm-lock.yaml', 'lockfileVersion: 5.4', 'pnpm install --frozen-lockfile', ['pnpm@7']],
    ['yarn.lock', '# yarn lockfile v1', 'yarn install --frozen-lockfile', []],
    ['yarn.lock', '__metadata:\n  version: 8', 'corepack enable && yarn install --immutable', ['corepack@latest']],
    ['bun.lock', '{}', 'bun install --frozen-lockfile', ['bun@1']],
  ])('installs with the tool that wrote %s (%s)', (file, content, installCommand, tools) => {
    expect(detectBuild(repo({ 'package.json': next, [file]: content }), settings())).toMatchObject({ installCommand, tools });
  });

  it('uses the exact declared package manager, but only a real version of it', () => {
    const plan = (packageManager: string) =>
      detectBuild(repo({ 'package.json': { ...next, packageManager }, 'pnpm-lock.yaml': "lockfileVersion: '9.0'" }), settings());
    expect(plan('pnpm@10.4.1+sha512.abc').tools).toEqual(['pnpm@10.4.1']);
    expect(plan('pnpm@https://evil.test/x.tgz').tools).toEqual(['pnpm@9']);
  });

  it.each([
    ['package-lock.json', '{"packages":{"apps/web":{}}}', '{"packages":{"":{}}}'],
    ['pnpm-lock.yaml', "lockfileVersion: '9.0'\nimporters:\n  apps/web:\n    x: 1", "lockfileVersion: '9.0'\nimporters:\n  .:\n    x: 1"],
    ['yarn.lock', '__metadata:\n"web@workspace:apps/web":', '__metadata:\n"web@workspace:apps/web-two":'],
  ])('installs at the repository root only if %s there includes the app', (file, member, separate) => {
    const plan = (lock: string) =>
      detectBuild(repo({ 'apps/web/package.json': next, 'package.json': {}, [file]: lock }), settings({ rootDir: 'apps/web' }));
    expect(plan(member)).toMatchObject({ rootDir: 'apps/web', installDir: '' });
    expect(plan(separate)).toMatchObject({ installDir: 'apps/web', installCommand: 'npm install' });
  });

  it('picks Node from the setting, then engines, then 22', () => {
    const plan = (engines: string | undefined, nodeVersion: string | null = null) =>
      detectBuild(repo({ 'package.json': { ...next, engines: { node: engines } } }), settings({ nodeVersion })).nodeMajor;
    expect(plan(undefined)).toBe(22);
    expect(plan('>=18')).toBe(22);
    expect(plan('20.x')).toBe(20);
    expect(plan('>=24')).toBe(24);
    expect(plan('20.x', '24')).toBe(24);
    expect(() => plan(undefined, '12')).toThrow('not supported');
  });

  it('takes an app with only a start script for a Node server', () => {
    const plan = (scripts: object, over: Partial<ProjectSettings> = {}, dependencies = {}) =>
      detectBuild(repo({ 'package.json': { scripts, dependencies } }), settings(over));
    expect(plan({ start: 'node a.js' })).toMatchObject({ framework: 'node', buildCommand: null, startCommand: 'node a.js' });
    expect(plan({ start: 'node a.js', build: 'tsc' }).buildCommand).toBe('npm run build');
    expect(plan({ start: 'node a.js', prestart: 'migrate' }).startCommand).toBe('set -e\nmigrate\nnode a.js');
    expect(plan({ start: 'node a.js', prestart: 'migrate' }, { startCommand: 'node b.js' }).startCommand).toBe('node b.js');
  });

  it('leaves the start script of a known framework alone, unless a start command is set', () => {
    const plan = (dependency: string, over: Partial<ProjectSettings> = {}) =>
      detectBuild(repo({ 'package.json': { scripts: { start: 'node a.js' }, dependencies: { [dependency]: '1' } } }), settings(over));
    for (const [dependency, framework] of [['next', 'next'], ['vite', 'vite'], ['react-scripts', 'cra']] as const) {
      expect(plan(dependency)).toMatchObject({ framework, startCommand: null });
      expect(plan(dependency, { startCommand: 'node b.js' })).toMatchObject({ framework: 'node', startCommand: 'node b.js' });
    }
    expect(plan('express', { outputDir: 'site', buildCommand: 'make' }).framework).toBe('static');
  });

  it('explains what is missing', () => {
    expect(() => detectBuild(repo({}), settings())).toThrow('No package.json');
    expect(() => detectBuild(repo({ 'package.json': '{' }), settings())).toThrow('not valid JSON');
    expect(() => detectBuild(repo({ 'package.json': {} }), settings())).toThrow('No supported framework');
  });
});

describe('Dockerfile', () => {
  it('keeps commands inside one instruction', () => {
    const plan = detectBuild(repo({ 'package.json': next }), settings({ buildCommand: 'echo "a"\nUSER root\nRUN evil' }));
    const file = renderDockerfile(plan, { projectId: 'p1', heapMb: 1024 });
    expect(file.split('\n').filter((l) => /^(USER root|RUN evil)/.test(l))).toEqual([]);
  });

  it('hands a start command over exactly', () => {
    const command = `echo "it's" '$HOME'\nUSER root`;
    const file = renderDockerfile(detectBuild(repo({ 'package.json': {} }), settings({ startCommand: command })), { projectId: 'p1', heapMb: 1 });
    expect(file).not.toMatch(/^USER root/m);
    const assemble = file.split('\n').find((line) => line.includes('assemble.sh'))!;
    const start = (JSON.parse(assemble.slice(assemble.indexOf('['))) as string[]).at(-1)!;
    expect(start.endsWith(` bash --posix -c ${shellQuote(command)}`)).toBe(true);
    expect(execFileSync('sh', ['-s'], { input: `printf %s ${shellQuote(command)}`, encoding: 'utf8' })).toBe(command);
  });

  it('adds the package manager to the image of a Node server only', () => {
    const lock = { 'pnpm-lock.yaml': "lockfileVersion: '9.0'" };
    const runtime = (pkg: object) =>
      renderDockerfile(detectBuild(repo({ 'package.json': pkg, ...lock }), settings()), { projectId: 'p1', heapMb: 1 }).split('AS server')[1];
    expect(runtime({ scripts: { start: 'pnpm serve' } })).toContain('"pnpm@9"');
    expect(runtime(next)).not.toContain('pnpm');
  });

  it('lets a server write to its lasting folders', () => {
    const render = (pkg: object, rootDir = '') =>
      renderDockerfile(detectBuild(repo({ [rootDir ? `${rootDir}/package.json` : 'package.json']: pkg }), settings({ rootDir })), { projectId: 'p1', heapMb: 1, storage: ['data'] });
    expect(render(next)).toContain('"node","/srv/data"]');
    expect(render({ scripts: { start: 'node a.js' } }, 'apps/api')).toContain('"node","/srv","/srv/apps/api","/srv/apps/api/data"]');
  });

  it('shares no cache between forks and the project itself', () => {
    const plan = detectBuild(repo({ 'package.json': next }), settings());
    const caches = (isFork: boolean) =>
      [...renderDockerfile(plan, { projectId: 'p1', heapMb: 1, isFork }).matchAll(/type=cache,id=([^,]+)/g)].map((m) => m[1]);
    expect(caches(true).length).toBe(3);
    expect(caches(true).filter((id) => caches(false).includes(id))).toEqual([]);
  });

  it('uses the Next.js cache only for Next.js', () => {
    const render = (pkg: object) => renderDockerfile(detectBuild(repo({ 'package.json': pkg }), settings()), { projectId: 'p1', heapMb: 1 });
    expect(render(next)).toContain('id=levi-next-p1,target=/app/.next/cache');
    expect(render({ dependencies: { vite: '8' } })).not.toContain('levi-next');
  });
});

describe('env vars', () => {
  it('survive a shell exactly', () => {
    const value = `it's $HOME \`id\` "q" \\ \n second line é`;
    const script = `${toShellExports({ VALUE: value })}printf %s "$VALUE"`;
    expect(execFileSync('sh', ['-s'], { input: script, encoding: 'utf8' })).toBe(value);
  });

  it('reject names that are not names', () => {
    for (const name of ['', '1A', 'A-B', 'A;id', 'A=B', 'PORT']) expect(() => toShellExports({ [name]: 'x' })).toThrow();
  });
});

describe('encryption', () => {
  const key = randomBytes(32);

  it('round-trips, with a different result each time', () => {
    const a = encrypt(key, 'ctx', 'sécret');
    expect(decrypt(key, 'ctx', a)).toBe('sécret');
    expect(decrypt(key, 'ctx', encrypt(key, 'ctx', ''))).toBe('');
    expect(encrypt(key, 'ctx', 'sécret')).not.toBe(a);
  });

  it('fails for another key, another context or changed data', () => {
    const value = encrypt(key, 'ctx', 'secret');
    const parts = value.split('.');
    parts[3] = Buffer.from('sEcret').toString('base64');
    expect(() => decrypt(randomBytes(32), 'ctx', value)).toThrow();
    expect(() => decrypt(key, 'other', value)).toThrow();
    expect(() => decrypt(key, 'ctx', parts.join('.'))).toThrow();
  });

  it('needs a full-length key', () => {
    expect(() => parseMasterKey('c2hvcnQ=')).toThrow('32 bytes');
  });
});

describe('input checks', () => {
  it('accepts normal branches, and harmless odd ones', () => {
    for (const b of ['main', 'feature/new-cart', 'v1.2', 'fix_#12', '$(reboot)', 'a;b']) expect(() => assertBranch(b)).not.toThrow();
  });

  it('rejects branches git would read as something else', () => {
    for (const b of ['', '-x', '--upload-pack=id', 'a:b', 'a b', 'a..b', 'a^', 'a.lock', '/a', 'a/', 'a//b', '@', 'a\nb', 'a@{1}']) {
      expect(() => assertBranch(b), b).toThrow();
    }
  });

  it('only takes https repositories', () => {
    expect(() => assertRepoUrl('https://github.com/a/b')).not.toThrow();
    for (const u of ['git@github.com:a/b', 'ext::sh -c id', 'http://a/b', 'file:///etc', 'https://u:p@h/r', '--x']) {
      expect(() => assertRepoUrl(u), u).toThrow();
    }
  });

  it('knows repositories of its GitHub server, and only those', () => {
    const shop = { owner: 'you', name: 'my.shop' };
    for (const u of ['https://github.com/you/my.shop', 'https://github.com/you/my.shop.git', 'https://github.com/you/my.shop/']) {
      expect(githubRepo(u, 'https://github.com')).toEqual(shop);
    }
    for (const u of ['https://github.com.evil.test/you/shop', 'https://github.com/you', 'https://github.com/a/b/c', 'nonsense']) {
      expect(githubRepo(u, 'https://github.com')).toBeUndefined();
    }
    expect(() => assertRepoUrl('http://git.corp:3000/a/b', { githubUrl: 'http://git.corp:3000' })).not.toThrow();
    expect(() => assertRepoUrl('http://other.corp:3000/a/b', { githubUrl: 'http://git.corp:3000' })).toThrow();
  });

  it('names fork branches so that they cannot be a branch of the repository', () => {
    expect(() => assertForkBranch('octocat:main')).not.toThrow();
    expect(() => assertBranch('octocat:main')).toThrow();
    for (const l of ['main', ':main', 'a b:main', 'octocat:--x']) expect(() => assertForkBranch(l), l).toThrow();
  });

  it('keeps the root directory inside the repository', () => {
    expect(normalizeRootDir('./apps/web/')).toBe('apps/web');
    expect(normalizeRootDir('')).toBe('');
    for (const d of ['..', 'a/../..', '/etc', "a'b", 'a b', 'a\nb']) expect(() => normalizeRootDir(d), d).toThrow();
  });

  it('keeps lasting folders inside the app, apart, and away from what a build makes', () => {
    expect(parseFolders(['./uploads/', 'data', 'data', 'data-2'])).toEqual(['data', 'data-2', 'uploads']);
    for (const f of [[''], ['.'], ['/data'], ['../x'], ['node_modules'], ['a/.next'], ['data', 'data/ghosts']]) expect(() => parseFolders(f), String(f)).toThrow();
  });

  it('checks project names', () => {
    for (const s of ['a', 'shop', 'my-shop-2']) expect(() => assertProjectSlug(s)).not.toThrow();
    for (const s of ['', '-a', 'a-', 'A', '1a', 'a.b', 'a-git-b', 'levi', 'a'.repeat(41)]) expect(() => assertProjectSlug(s), s).toThrow();
  });
});
