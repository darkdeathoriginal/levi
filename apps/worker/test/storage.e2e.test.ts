// Apps that keep data between deployments.
import { branchHost, containerName, productionHost, volumeName } from '@levi/core';
import { createDeployment, findDeployment, findProject, type Project, requestProjectDeletion, requestPromotion, setAutoPromote, setEnvVar } from '@levi/db';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  db,
  deleteTestProjects,
  deploy,
  deployOk,
  docker,
  dockerStatus,
  finished,
  get,
  levi,
  logOf,
  newProject,
  pool,
  PREFIX,
  production,
  push,
  stack,
  waitFor,
  WORKER,
} from './stack.ts';

const slug = `${PREFIX}storage`;
const host = productionHost(slug, stack.domain);
const backups = fileURLToPath(new URL('../../../infra/backups', import.meta.url));
const saved = () => (existsSync(backups) ? readdirSync(backups).sort() : []);
const before = new Set(saved());

interface State {
  version: string;
  visits: number;
  events: string[];
}
const ask = async (h = host, url = '/'): Promise<State> => JSON.parse((await get(h, url)).body);
/** Every version had stopped before the next one started. */
const neverTwoAtOnce = (events: string[]) => events.every((e, i) => e === (i % 2 ? 'stop' : 'start'));
const set = (name: string, value: string) => setEnvVar(db, stack.key, project.id, 'production', name, value);

let project: Project;
let volume: string;
let v1: string;

beforeAll(async () => {
  await deleteTestProjects();
  await push(slug, 'node-server');
  project = await newProject('storage', { storage: ['data'] });
  volume = volumeName(project.id, 'data');
});

afterAll(async () => {
  await deleteTestProjects();
  for (const name of saved()) if (!before.has(name)) rmSync(path.join(backups, name), { recursive: true });
  await pool.end();
});

it('keeps data from one deployment to the next, and never runs two versions with it', async () => {
  await set('VERSION', 'v1');
  v1 = (await deployOk(project)).id;
  await ask(host, '/visit');
  expect(await ask(host, '/visit')).toMatchObject({ version: 'v1', visits: 2 });

  await set('VERSION', 'v2');
  const second = await deployOk(project);
  const state = await ask();
  expect(state).toMatchObject({ version: 'v2', visits: 2, events: ['start', 'stop', 'start'] });
  await waitFor('the log', async () => (await logOf(second.id)).includes('in place of the running version'));
});

it('brings the running version back when the next one does not start', async () => {
  const live = await production(project);
  await set('CRASH', '1');
  const failed = await deploy(project);
  await set('CRASH', '');
  expect(failed.state).toBe('failed');
  expect(failed.error).toContain('exit code 9');
  expect(await production(project)).toBe(live);
  // At once, and not only at the next regular check.
  const state = await ask();
  expect(state).toMatchObject({ version: 'v2', visits: 2 });
  expect(neverTwoAtOnce(state.events)).toBe(true);
});

it('keeps the data in a rollback, and lets a version that is not live wait', async () => {
  await ask(host, '/visit');
  await requestPromotion(db, project.id, v1);
  await waitFor('v1', async () => (await production(project)) === v1);
  expect(await ask()).toMatchObject({ version: 'v1', visits: 3 });

  await set('VERSION', 'v3');
  const waiting = await deployOk(project); // automatic promotion is paused now
  await waitFor('the log', async () => (await logOf(waiting.id)).includes('Ready, but not running'));
  expect((await dockerStatus('inspect', containerName(waiting.id))).code).not.toBe(0);
  expect(await ask()).toMatchObject({ version: 'v1', visits: 3 });
  expect(await ask(branchHost(slug, 'main', stack.domain))).toMatchObject({ version: 'v1' });

  await requestPromotion(db, project.id, waiting.id);
  await waitFor('v3', async () => (await production(project)) === waiting.id);
  const state = await ask();
  expect(state).toMatchObject({ version: 'v3', visits: 3 });
  expect(neverTwoAtOnce(state.events)).toBe(true);
});

it('gives a preview an empty folder of its own', async () => {
  await push(slug, 'node-server', 'feature');
  const preview = await deployOk(project, 'feature');
  expect((await ask(branchHost(slug, 'feature', stack.domain), '/visit')).visits).toBe(1);
  expect((await ask()).visits).toBe(3);
  const [info] = JSON.parse(await docker('inspect', containerName(preview.id)));
  expect(info.Mounts).toEqual([]);
  await push(slug, 'node-server');
});

it('settles with one version after the worker was killed during a switch', async () => {
  await set('VERSION', 'v4');
  await set('START_MS', '15000');
  await setAutoPromote(db, project.id, true);
  const { id } = await createDeployment(db, stack.key, project);
  await waitFor('the new version to start', async () => (await dockerStatus('exec', containerName(id), 'true')).code === 0, 120_000);
  await docker('kill', WORKER);
  await docker('start', WORKER);
  await waitFor('the old version', async () => (await ask().catch(() => undefined))?.version === 'v3', 60_000);
  const users = async () => (await docker('ps', '--quiet', '--filter', `volume=${volume}`)).split('\n').filter(Boolean).length;
  expect(await users()).toBe(1);
  expect((await finished(id)).state).toBe('ready');
  expect(await ask()).toMatchObject({ version: 'v4', visits: 3 });
  expect(await users()).toBe(1);
  await set('START_MS', '0');
});

it('backs data up while it is in use, and goes back to it', async () => {
  const first = await levi('backup');
  expect(first.code, first.output).toBe(0);
  expect(first.output).toContain(`Saved data of ${slug}`);
  await levi('backup');
  const folders = saved().filter((f) => f.endsWith('.data') && !before.has(f)).map((f) => path.join(backups, f));
  expect(folders.length).toBe(2);
  const files = folders.map((f) => path.join(f, `${slug}.${project.id.slice(0, 8)}`, 'data.tar.gz'));
  // The same file twice, so data that does not change takes no space again.
  expect(statSync(files[1]!).ino).toBe(statSync(files[0]!).ino);

  expect((await ask(host, '/visit')).visits).toBe(4);
  // The backup that is made first must not push out the one to go back to.
  process.env.LEVI_KEEP_BACKUPS = '1';
  const imported = await levi('data', 'import', slug, 'data', files[0]!.replaceAll('\\', '/'), '--yes');
  delete process.env.LEVI_KEEP_BACKUPS;
  expect(existsSync(files[0]!)).toBe(true);
  expect(imported.code, imported.output).toBe(0);
  await waitFor('the app', async () => (await ask().catch(() => undefined))?.visits === 3);
  expect((await ask(host, '/visit')).visits).toBe(4); // it can write to what was imported

  // The way in for an app that moves to Levi: the folder it used before.
  const old = mkdtempSync(path.join(tmpdir(), 'levi-'));
  writeFileSync(path.join(old, 'events.txt'), 'from another server\n');
  const moved = await levi('data', 'import', slug, 'data', old.replaceAll('\\', '/'), '--yes');
  rmSync(old, { recursive: true });
  expect(moved.code, moved.output).toBe(0);
  const state = await waitFor('the app', () => ask().catch(() => undefined));
  expect(state).toMatchObject({ visits: 0, events: ['from another server', 'start'] });

  const bad = await levi('data', 'import', slug, 'data', 'package.json', '--yes');
  expect(bad.output).toContain('is not a .tar.gz file');
  expect((await ask()).events[0]).toBe('from another server');
});

it('copies backups to another place, encrypted, and brings them back', async () => {
  // A folder instead of Google Drive.
  const settings = mkdtempSync(path.join(tmpdir(), 'levi-'));
  const drive = path.join(settings, 'drive');
  mkdirSync(drive);
  const reach = (folder: string) => writeFileSync(path.join(settings, 'rclone.conf'), `[offsite]\ntype = alias\nremote = ${folder}\n`);
  reach('/settings/drive');
  process.env.LEVI_OFFSITE_DIR = settings;
  try {
    const made = await levi('backup');
    expect(made.code, made.output).toBe(0);
    const dump = saved().filter((f) => f.endsWith('.dump')).at(-1)!;
    expect(made.output).toContain(`Copied ${dump} off the server`);
    expect((await levi('offsite')).output).toContain('1 snapshots');

    const files = readdirSync(drive, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
    expect(files.map((f) => f.name).join()).not.toMatch(/dump|tar/);
    for (const f of files) {
      const bytes = readFileSync(path.join(f.parentPath, f.name));
      for (const plain of ['PGDMP', slug]) expect(bytes.includes(plain)).toBe(false);
    }

    const mine = [dump, path.join(dump.replace('.dump', '.data'), `${slug}.${project.id.slice(0, 8)}`, 'data.tar.gz')];
    const original = mine.map((f) => readFileSync(path.join(backups, f)));
    const back = await levi('offsite', 'get');
    expect(back.code, back.output).toBe(0);
    expect(mine.map((f) => readFileSync(path.join(backups, 'offsite', f)))).toEqual(original);

    // The other place cannot be reached: the backup here still counts, but it does not look like a success.
    reach('nowhere:');
    const count = saved().length;
    const alone = await levi('backup');
    expect(alone.code).not.toBe(0);
    expect(alone.output).toContain('could not be copied off it');
    expect(saved().length).toBe(count + 2);
  } finally {
    delete process.env.LEVI_OFFSITE_DIR;
    rmSync(settings, { recursive: true, force: true });
  }
});

it('keeps the data of a deleted project until someone deletes that too', async () => {
  const list = await levi('data');
  expect(list.output).toMatch(new RegExp(`${slug} +data .* yes +${volume}`));
  expect((await levi('data', 'delete', volume, '--yes')).output).toContain('still uses it');

  await requestProjectDeletion(db, project.id);
  const gone = async () => (await findProject(db, slug)) === undefined && !(await findDeployment(db, v1));
  await waitFor('the project to be deleted', gone, 120_000);
  expect((await levi('data')).output).toMatch(new RegExp(`${slug} +data .* no +${volume}`));
  expect((await levi('data', 'delete', volume, '--yes')).output).toContain('Deleted');
  expect((await dockerStatus('volume', 'inspect', volume)).code).not.toBe(0);
});
