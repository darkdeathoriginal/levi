import semver from 'semver';

export type Framework = 'next' | 'vite' | 'cra' | 'static' | 'node';

export interface ProjectSettings {
  rootDir: string;
  installCommand: string | null;
  buildCommand: string | null;
  outputDir: string | null;
  /** Makes the app a Node server, whatever framework it uses. */
  startCommand: string | null;
  nodeVersion: string | null;
}

/** What detection needs to see of a checkout. Paths are relative to the repository. */
export interface RepoFiles {
  read(path: string): string | undefined;
  exists(path: string): boolean;
}

export interface BuildPlan {
  framework: Framework;
  nodeMajor: number;
  rootDir: string;
  /** Where the lockfile is; dependencies are installed there. */
  installDir: string;
  packageManager: 'npm' | 'pnpm' | 'yarn' | 'bun';
  /** Global packages to add to the build image first. */
  tools: string[];
  installCommand: string;
  /** Only a Node server can do without one. */
  buildCommand: string | null;
  outputDir: string;
  /** Shell commands that run a Node server; null for everything else. */
  startCommand: string | null;
}

interface PackageJson {
  packageManager?: string;
  engines?: { node?: string };
  workspaces?: unknown;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/** In order of preference. */
const NODE_MAJORS = [22, 24, 20];
const LOCKFILES = {
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
  'package-lock.json': 'npm',
  'npm-shrinkwrap.json': 'npm',
} as const;

const join = (dir: string, file: string) => (dir ? `${dir}/${file}` : file);

function readPackageJson(files: RepoFiles, dir: string): PackageJson | undefined {
  const text = files.read(join(dir, 'package.json'));
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as PackageJson;
  } catch {
    throw new Error(`${join(dir, 'package.json')} is not valid JSON`);
  }
}

function pickNode(setting: string | null, pkg: PackageJson): number {
  if (setting) {
    const major = Number(/^v?(\d+)/.exec(setting)?.[1]);
    if (!NODE_MAJORS.includes(major)) throw new Error(`Node ${setting} is not supported; use 20, 22 or 24`);
    return major;
  }
  const range = pkg.engines?.node;
  if (!range || !semver.validRange(range)) return NODE_MAJORS[0]!;
  return NODE_MAJORS.find((major) => semver.intersects(range, `^${major}.0.0`)) ?? NODE_MAJORS[0]!;
}

/**
 * Whether a lockfile at the top of the repository includes the app in `dir`. Some repositories keep
 * separate apps next to their own tooling; installing at the top would then skip the app.
 */
function lockfileCovers(manager: string, lockfile: string, dir: string, top: PackageJson | undefined): boolean {
  switch (manager) {
    case 'pnpm':
      return lockfile.split('\n').some((line) => /^ {2}\S/.test(line) && line.trim().replace(/['"]/g, '') === `${dir}:`);
    case 'npm':
      try {
        return (JSON.parse(lockfile) as { packages?: object }).packages?.hasOwnProperty(dir) ?? false;
      } catch {
        throw new Error('package-lock.json is not valid JSON');
      }
    default:
      if (/^__metadata:/m.test(lockfile)) return lockfile.includes(`@workspace:${dir}"`);
      return top?.workspaces !== undefined;
  }
}

function pickPackageManager(files: RepoFiles, rootDir: string, pkg: PackageJson) {
  for (const dir of new Set([rootDir, ''])) {
    for (const [file, manager] of Object.entries(LOCKFILES)) {
      if (!files.exists(join(dir, file))) continue;
      const lockfile = files.read(join(dir, file)) ?? '';
      const here = dir === rootDir ? pkg : readPackageJson(files, dir);
      if (dir !== rootDir && !lockfileCovers(manager, lockfile, rootDir, here)) continue;
      const declared = pkg.packageManager ?? here?.packageManager;
      const [name, version] = (declared ?? '').split('+')[0]!.split('@');
      const exact = name === manager && version && semver.valid(version) ? version : undefined;
      return { manager, installDir: dir, version: exact, lockfile };
    }
  }
  return { manager: 'npm' as const, installDir: rootDir, version: undefined, lockfile: undefined };
}

/** The pnpm major that wrote this lockfile, so it is read without being migrated. */
function pnpmFor(lockfile: string): string {
  const version = Number(/^lockfileVersion:\s*['"]?(\d+)/m.exec(lockfile)?.[1]);
  return version === 5 ? '7' : version === 6 ? '8' : '9';
}

function installFor(pm: ReturnType<typeof pickPackageManager>): { tools: string[]; command: string } {
  switch (pm.manager) {
    case 'npm':
      return {
        tools: pm.version ? [`npm@${pm.version}`] : [],
        command: pm.lockfile === undefined ? 'npm install' : 'npm ci',
      };
    case 'pnpm':
      return { tools: [`pnpm@${pm.version ?? pnpmFor(pm.lockfile ?? '')}`], command: 'pnpm install --frozen-lockfile' };
    case 'bun':
      return { tools: [`bun@${pm.version ?? '1'}`], command: 'bun install --frozen-lockfile' };
    case 'yarn':
      // Yarn 2+ lockfiles have __metadata. Corepack runs the version the repository asks for.
      return /^__metadata:/m.test(pm.lockfile ?? '')
        ? { tools: ['corepack@latest'], command: 'corepack enable && yarn install --immutable' }
        : { tools: [], command: 'yarn install --frozen-lockfile' };
  }
}

/** What `npm start` would run. Without npm in between, the server itself gets the signal to stop. */
function startFor(settings: ProjectSettings, scripts: Record<string, string> = {}): string {
  if (settings.startCommand) return settings.startCommand;
  return scripts.prestart ? `set -e\n${scripts.prestart}\n${scripts.start}` : scripts.start!;
}

export function detectBuild(files: RepoFiles, settings: ProjectSettings): BuildPlan {
  const { rootDir } = settings;
  const pkg = readPackageJson(files, rootDir);
  if (!pkg) throw new Error(`No package.json found in ${rootDir ? `"${rootDir}"` : 'the repository root'}`);

  const deps = { ...pkg.devDependencies, ...pkg.dependencies };
  let framework: Framework;
  if (settings.startCommand) framework = 'node';
  else if (deps.next) framework = 'next';
  else if (deps['react-scripts']) framework = 'cra';
  else if (deps.vite) framework = 'vite';
  else if (settings.outputDir) framework = 'static';
  else if (pkg.scripts?.start) framework = 'node';
  else {
    throw new Error(
      'No supported framework found (Next.js, Vite or Create React App), and no "start" script for a Node server. ' +
        'For another static site, set an output directory',
    );
  }

  const pm = pickPackageManager(files, rootDir, pkg);
  const install = installFor(pm);
  const fallbackBuild = { next: 'npx next build', vite: 'npx vite build', cra: 'npx react-scripts build', static: null, node: null };
  const buildCommand =
    settings.buildCommand ?? (pkg.scripts?.build ? `${pm.manager} run build` : fallbackBuild[framework]);
  if (!buildCommand && framework !== 'node') throw new Error('package.json has no "build" script; set a build command');

  return {
    framework,
    nodeMajor: pickNode(settings.nodeVersion, pkg),
    rootDir,
    installDir: pm.installDir,
    packageManager: pm.manager,
    tools: install.tools,
    installCommand: settings.installCommand ?? install.command,
    buildCommand,
    outputDir: settings.outputDir ?? { next: '.next', vite: 'dist', cra: 'build', static: '', node: '' }[framework],
    startCommand: framework === 'node' ? startFor(settings, pkg.scripts) : null,
  };
}
