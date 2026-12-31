import { branchHost, containerName, deploymentHost, productionHost } from '@levi/core';
import { createDeployment, findDeployment, findProject, requestPromotion, setAutoPromote, setEnvVar } from '@levi/db';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  db,
  deleteTestProjects,
  deploy,
  deployOk,
  docker,
  dockerStatus,
  finished,
  get,
  logOf,
  newProject,
  pool,
  PREFIX,
  production,
  push,
  stack,
  traffic,
  waitFor,
  WORKER,
} from './stack.ts';

const live = (name: string) => productionHost(PREFIX + name, stack.domain);
const firstMatch = (text: string, pattern: RegExp) => {
  const found = pattern.exec(text)?.[1];
  if (!found) throw new Error(`${pattern} is not in:\n${text.slice(0, 2000)}`);
  return found;
};

beforeAll(deleteTestProjects);
afterAll(async () => {
  if (!process.env.KEEP) await deleteTestProjects();
  await pool.end();
});

describe.concurrent('every kind of app', () => {
  it.each(['next13', 'next14', 'next15', 'next16', 'monorepo'])('%s', async (name) => {
    await push(PREFIX + name, name);
    const project = await newProject(name, name === 'monorepo' ? { rootDir: 'apps/web' } : {});
    await setEnvVar(db, stack.key, project.id, 'production', 'NEXT_PUBLIC_LABEL', `it's "baked" in`);
    await setEnvVar(db, stack.key, project.id, 'production', 'GREETING', 'hello from runtime');
    await deployOk(project);

    const home = await get(live(name));
    expect(home.status).toBe(200);
    expect(home.body).toContain('baked');
    expect(home.body).toContain('hello from runtime');
    const renderedAt = (html: string) => firstMatch(html, /rendered at (?:<!-- -->)?(\d+)/);
    expect(renderedAt((await get(live(name))).body)).not.toBe(renderedAt(home.body));

    const script = await get(live(name), firstMatch(home.body, /src="(\/_next\/static\/[^"]+\.js)/));
    expect(script.status).toBe(200);
    expect(script.headers['cache-control']).toContain('immutable');

    expect((await get(live(name), '/about')).body).toContain('clicked');
    expect((await get(live(name), '/hello.txt')).body).toBe('a static file\n');
    expect((await get(live(name), '/api/hello')).status).toBe(200);
    // Converted to WebP, so the image was really optimised and not just passed on.
    const image = await get(live(name), '/_next/image?url=%2Fpicture.png&w=64&q=75', 'image/webp');
    expect([image.status, image.headers['content-type']]).toEqual([200, 'image/webp']);
  });

  it('next-export', async () => {
    await push(`${PREFIX}next-export`, 'next-export');
    const project = await newProject('next-export');
    await setEnvVar(db, stack.key, project.id, 'production', 'NEXT_PUBLIC_LABEL', 'baked');
    expect((await deployOk(project)).kind).toBe('static');
    const host = live('next-export');
    expect((await get(host)).body).toContain('baked');
    expect((await get(host, '/about')).body).toContain('exported about');
    expect((await get(host, '/hello.txt')).body).toBe('a static file\n');
    expect((await get(host, '/missing')).status).toBe(404);
  });

  it.each([
    ['vite', 'VITE_LABEL', 'assets'],
    ['cra', 'REACT_APP_LABEL', 'static'],
  ])('%s', async (name, variable, assets) => {
    await push(PREFIX + name, name);
    const project = await newProject(name);
    await setEnvVar(db, stack.key, project.id, 'production', variable, 'baked-label');
    expect((await deployOk(project)).kind).toBe('static');
    const home = await get(live(name));
    expect((await get(live(name), '/some/client/route')).body).toBe(home.body);
    const script = await get(live(name), firstMatch(home.body, /src="(\/[^"]+\.js)"/));
    expect(script.body).toContain('baked-label');
    expect(script.headers['cache-control']).toContain('immutable');
    expect((await get(live(name), `/${assets}/missing.js`)).status).toBe(404);
    expect((await get(live(name), '/hello.txt')).body).toBe('a static file\n');
  });
});

describe('Node servers', () => {
  const host = live('node-server');

  it('run their start script, and get the signal to stop', async () => {
    await push(`${PREFIX}node-server`, 'node-server');
    const project = await newProject('node-server');
    await setEnvVar(db, stack.key, project.id, 'production', 'LABEL', `it's "baked" in`);
    await setEnvVar(db, stack.key, project.id, 'production', 'GREETING', 'hello from runtime');
    expect((await deployOk(project)).kind).toBe('server');
    expect(JSON.parse((await get(host)).body)).toMatchObject({
      label: `it's "baked" in`,
      prepared: 'prepared',
      mode: 'from the script',
      greeting: 'hello from runtime',
      getsSignals: true,
    });
  });

  it('have OpenSSL, which Prisma needs', async () => {
    const { productionDeploymentId } = (await findProject(db, `${PREFIX}node-server`))!;
    expect(await docker('exec', containerName(productionDeploymentId!), 'openssl', 'version')).toMatch(/^OpenSSL 3/);
  });

  it('can use WebSockets', async () => {
    // By hand, because the built-in client cannot be told which host to ask for.
    const headers = {
      host,
      connection: 'Upgrade',
      upgrade: 'websocket',
      'sec-websocket-version': '13',
      'sec-websocket-key': Buffer.alloc(16).toString('base64'),
    };
    const message = await new Promise<string>((resolve, reject) => {
      const request = http.get({ host: '127.0.0.1', port: stack.port, headers, agent: false });
      request.on('error', reject);
      request.on('response', (response) => reject(new Error(`No upgrade, but status ${response.statusCode}`)));
      request.on('upgrade', (_, socket, head) => {
        let received = head;
        const check = () => {
          // Two bytes of frame header, then the text.
          if (received.length < 2 || received.length < 2 + received[1]!) return;
          socket.destroy();
          resolve(received.subarray(2).toString('utf8'));
        };
        socket.on('data', (data: Buffer) => {
          received = Buffer.concat([received, data]);
          check();
        });
        check();
      });
    });
    expect(message).toBe('hello over a socket');
  });

  it('say what is wrong when they listen somewhere else', async () => {
    await push(`${PREFIX}wrong-port`, 'node-server');
    const project = await newProject('wrong-port', { startCommand: 'npm run prestart && PORT=4000 node server.js' });
    const failed = await deploy(project);
    expect(failed.state).toBe('failed');
    expect(failed.error).toContain('on the port in the PORT variable (3000)');
  });
});

describe.concurrent('a network problem during a build', () => {
  const offline = 'echo "npm error code ECONNRESET" >&2; exit 1';

  it('while packages are installed is tried again', async () => {
    await push(`${PREFIX}flaky`, 'node-server');
    // The folder for downloads stays between attempts, so it can hold a mark.
    const mark = `/levi-cache/e2e-${Date.now()}`;
    const project = await newProject('flaky', { installCommand: `if [ -e ${mark} ]; then rm ${mark}; npm ci; else touch ${mark}; ${offline}; fi` });
    const { id } = await deployOk(project);
    await waitFor('the log', async () => (await logOf(id)).includes('Live at'));
    expect((await logOf(id)).match(/Trying again.*/g)).toEqual(['Trying again in 10 seconds (attempt 2 of 3)']);
    expect((await get(live('flaky'))).status).toBe(200);
  });

  it("in the app's own build command is not, because that could change something elsewhere", async () => {
    await push(`${PREFIX}own-command`, 'node-server');
    const failed = await deploy(await newProject('own-command', { buildCommand: offline }));
    expect([failed.state, failed.error]).toEqual(['failed', 'The build command failed with exit code 1']);
    await waitFor('the log', async () => (await logOf(failed.id)).includes('Failed:'));
    expect(await logOf(failed.id)).toContain('npm error code ECONNRESET');
    expect(await logOf(failed.id)).not.toContain('Trying again');
  });
});

describe('changing what is live', () => {
  const name = 'lifecycle';
  const host = live(name);
  const version = async (h = host) => JSON.parse((await get(h, '/api/hello')).body).version;
  const setVersion = async (value: string) => {
    const project = (await findProject(db, PREFIX + name))!;
    await setEnvVar(db, stack.key, project.id, 'production', 'VERSION', value);
    return project;
  };
  let v1: string;
  let v3: string;

  it('serves the first version', async () => {
    await push(PREFIX + name, 'next16');
    await newProject(name);
    v1 = (await deployOk(await setVersion('v1'))).id;
    expect(await version()).toBe('v1');
  });

  it.each([
    ['broken-build', 'exit code 1', 'does-not-exist'],
    ['crash-on-start', 'exit code 7', 'fixture: crashing on purpose'],
  ])('keeps it live when the next one is %s', async (fixture, reason, detail) => {
    await push(PREFIX + name, fixture);
    const project = await setVersion('never');
    const requests = traffic(host, '/api/hello');
    const failed = await deploy(project);
    const result = await requests.stop();
    expect(failed.state).toBe('failed');
    expect(failed.error).toContain(reason);
    await waitFor('the log', async () => (await logOf(failed.id)).includes(detail));
    expect(result.failures).toEqual([]);
    expect(result.bodies).toEqual(['{"version":"v1"}']);
    expect(await production(project)).toBe(v1);
    expect((await dockerStatus('inspect', containerName(failed.id))).code).not.toBe(0);
    expect((await get(deploymentHost(project.slug, failed.id, stack.domain))).status).toBe(404);
  });

  it('switches to a new version without a failed request', async () => {
    await push(PREFIX + name, 'next16');
    const project = await setVersion('v2');
    const requests = traffic(host, '/api/hello');
    const { id } = await createDeployment(db, stack.key, project);
    // Slow requests that are open at the moment of the switch must finish on the old version.
    const slow: Promise<{ status: number }>[] = [];
    while ((await findDeployment(db, id))!.state !== 'ready') {
      slow.push(get(host, '/api/hello?wait=4000'));
      await sleep(250);
    }
    expect((await finished(id)).state).toBe('ready');
    await waitFor('v2', async () => (await version()) === 'v2');
    await waitFor('the old container to stop', async () => (await dockerStatus('inspect', containerName(v1))).code !== 0);
    const result = await requests.stop();
    expect(result.failures).toEqual([]);
    expect(result.bodies.sort()).toEqual(['{"version":"v1"}', '{"version":"v2"}']);
    for (const reply of await Promise.all(slow)) expect(reply.status).toBe(200);
  });

  it('rolls back without a rebuild or a failed request, and pauses automatic promotion', async () => {
    const project = (await findProject(db, PREFIX + name))!;
    const requests = traffic(host, '/api/hello');
    await requestPromotion(db, project.id, v1);
    await waitFor('v1', async () => (await version()) === 'v1');
    await sleep(12_000); // past the moment the replaced container stops
    expect((await requests.stop()).failures).toEqual([]);
    expect(await findProject(db, project.slug)).toMatchObject({
      productionDeploymentId: v1,
      autoPromote: false,
      requestError: null,
    });
  });

  it('keeps the rollback when someone pushes, and still shows the new version', async () => {
    const project = await setVersion('v3');
    v3 = (await deployOk(project)).id;
    expect(await production(project)).toBe(v1);
    expect(await version()).toBe('v1');
    const preview = await get(branchHost(project.slug, 'main', stack.domain), '/api/hello');
    expect(preview.body).toContain('v3');
    expect(preview.headers['x-robots-tag']).toBe('noindex');
    expect((await get(host, '/api/hello')).headers['x-robots-tag']).toBeUndefined();

    await setAutoPromote(db, project.id, true);
    await requestPromotion(db, project.id, v3);
    await waitFor('v3', async () => (await version()) === 'v3');
  });

  it('brings back an app whose container disappeared', async () => {
    await docker('rm', '--force', containerName(v3));
    await waitFor('v3 to return', async () => (await get(host, '/api/hello')).status === 200, 90_000);
    expect(await version()).toBe('v3');
  });

  it('serves everything again after all containers were stopped', async () => {
    const containers = [WORKER, 'levi-traefik-1', 'levi-postgres-1', containerName(v3)];
    await docker('stop', ...containers);
    await docker('start', 'levi-postgres-1', 'levi-traefik-1', WORKER);
    await waitFor('v3 to return', async () => (await get(host, '/api/hello').catch(() => undefined))?.status === 200, 90_000);
  });

  it('finishes a deployment after the worker was killed in the middle of it', async () => {
    const project = await setVersion('v4');
    const { id } = await createDeployment(db, stack.key, project);
    await waitFor('the build', async () => (await logOf(id)).includes('npm run build'), 300_000);
    await docker('kill', WORKER);
    expect(await version()).toBe('v3'); // apps do not depend on the worker
    await docker('start', WORKER);
    const result = await finished(id);
    expect([result.state, result.attempts]).toEqual(['ready', 2]);
    await waitFor('v4', async () => (await version()) === 'v4');
  });
});

describe('isolation', () => {
  const name = 'isolation';
  const branch = 'x;$(id>pwned)';
  const secret = 'do-not-leak-7f3a9c';
  let id: string;
  let image: string;

  it('deploys a branch with a hostile name like any other', async () => {
    await push(PREFIX + name, 'next16', branch);
    const project = await newProject(name);
    await setEnvVar(db, stack.key, project.id, 'preview', 'API_SECRET', secret);
    const deployment = await deployOk(project, branch);
    id = deployment.id;
    image = deployment.image!;
    expect((await get(branchHost(project.slug, branch, stack.domain))).status).toBe(200);
    expect((await get(live(name))).status).toBe(404); // a preview is never production
    expect(await docker('exec', WORKER, 'find', '/', '-xdev', '-name', 'pwned*', '-not', '-path', '/proc/*')).toBe('');
  });

  it('keeps secrets out of the image, the build log and the database', async () => {
    const container = containerName(id);
    expect(await docker('exec', container, 'printenv', 'API_SECRET')).toBe(secret);
    expect(await docker('history', '--no-trunc', image)).not.toContain(secret);
    const found = await dockerStatus('run', '--rm', '--user', 'root', '--entrypoint', 'grep', image, '-rlF', secret, '/srv', '/levi', '/tmp', '/home', '/etc');
    expect(found).toEqual({ code: 1, output: '' }); // 1: searched, nothing found
    expect(await logOf(id)).not.toContain(secret);
    expect((await findDeployment(db, id))!.envSnapshot).not.toContain(secret);
  });

  it('gives the app few rights and no way to the database', async () => {
    const container = containerName(id);
    expect(await docker('exec', container, 'id', '-u')).toBe('1000');
    const [info] = JSON.parse(await docker('inspect', container));
    expect(info.HostConfig).toMatchObject({
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges'],
      Memory: 512 * 1024 * 1024,
      PidsLimit: 256,
      RestartPolicy: { Name: 'unless-stopped' },
    });
    expect(Object.keys(info.NetworkSettings.Networks)).toEqual([`levi_net_${id}`]);
    expect(info.HostConfig.Binds ?? []).toEqual([]);

    const [postgres] = JSON.parse(await docker('inspect', 'levi-postgres-1'));
    const address = postgres.NetworkSettings.Networks.levi_control.IPAddress as string;
    const connectTo = (host: string, port: number) =>
      docker('exec', container, 'node', '-e', `
        const s = require('net').connect({ host: '${host}', port: ${port}, timeout: 3000 });
        s.on('connect', () => { console.log('open'); process.exit(); });
        s.on('timeout', () => { console.log('closed'); process.exit(); });
        s.on('error', () => { console.log('closed'); process.exit(); });`);
    expect(await connectTo('levi-traefik-1', 80)).toBe('open'); // the check itself works, and Traefik is in its network
    expect(await connectTo(address, 5432)).toBe('closed');
    expect(await connectTo('postgres', 5432)).toBe('closed');
  });
});
