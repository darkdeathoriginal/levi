import { claimDeployment, closeInterruptedRuns, connect, findProjectById, recoverInterrupted, WAKE_CHANNEL } from '@levi/db';
import { runMigrations } from '@levi/db/migrate';
import { EventEmitter, once } from 'node:events';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { AppWatch } from './app-watch.ts';
import { Builder } from './build.ts';
import { loadConfig } from './config.ts';
import { Containers } from './containers.ts';
import { Control } from './control.ts';
import { announceFailure, deploy } from './deploy.ts';
import { serveDashboard } from './database-server.ts';
import { DomainCheck } from './domains.ts';
import { GithubSync } from './github.ts';
import { JobRunner } from './jobs.ts';
import { Notifier } from './notifier.ts';
import { Pauser } from './pauser.ts';
import { ServerHealth } from './server-health.ts';
import { Telemetry } from './telemetry.ts';

const READY_FILE = '/tmp/levi-worker-ready';
const WORKER_LOCK = 7_235_001;
const RECONCILE_MS = 60_000;
const HEALTH_MS = 5 * 60_000;
const FOLLOW_MS = 30_000;
const MEASURE_MS = 15_000;

const config = loadConfig();
const shutdown = new AbortController();
const { signal } = shutdown;
const wake = new EventEmitter().setMaxListeners(0);
const { db, pool } = connect(config.databaseUrl);

await rm(READY_FILE, { force: true });

// One connection holds the lock for as long as this worker lives, so two workers never act at once.
const session = await pool.connect();
session.on('error', (error) => {
  console.error('Lost the database session; stopping so that another start can take over:', error.message);
  process.exit(1);
});
for (let waiting = false; ; waiting = true) {
  const { rows } = await session.query<{ locked: boolean }>('select pg_try_advisory_lock($1) as locked', [WORKER_LOCK]);
  if (rows[0]?.locked) break;
  if (!waiting) console.log('Another worker is active; waiting for it to stop');
  await sleep(1_000);
}
session.on('notification', () => wake.emit('wake'));
await session.query(`listen ${WAKE_CHANNEL}`);

await runMigrations(db);
await rm(path.join(config.workDir, 'jobs'), { recursive: true, force: true });
const interrupted = await recoverInterrupted(db, config.maxAttempts);
for (const d of interrupted.stuck) console.log(`Deployment ${d.id} was interrupted while ${d.state}`);

await closeInterruptedRuns(db);

const containers = new Containers(config);
const telemetry = new Telemetry(config, db, containers, signal);
const control = new Control(config, db, containers, telemetry, signal);
const github = new GithubSync(config, db);
const domainCheck = new DomainCheck(config, db);
const builder = new Builder(config, signal);
const notifier = new Notifier(config, signal);
const health = new ServerHealth(config, db, containers, builder, notifier, signal);
const appWatch = new AppWatch(config, db, containers, notifier);
const pauser = new Pauser(config, db, containers, control);
const jobs = new JobRunner(config, db, notifier, signal, async (id) => {
  await control.wake(id);
  pauser.touch(id);
});
for (const d of interrupted.failed) {
  const project = await findProjectById(db, d.projectId);
  if (project) announceFailure(notifier, config, project, d, d.error);
}

/** Resolves when there may be something to do, or after a while in case a wake-up was missed. */
async function idle(ms: number): Promise<void> {
  const timer = new AbortController();
  const stop = AbortSignal.any([timer.signal, signal]);
  await Promise.race([once(wake, 'wake', { signal: stop }), sleep(ms, undefined, { signal: stop })]).catch(() => undefined);
  timer.abort();
}

async function keepRunning(name: string, step: () => Promise<void>): Promise<void> {
  while (!signal.aborted) {
    try {
      await step();
    } catch (error) {
      if (signal.aborted) return;
      console.error(`${name}:`, error);
      await idle(5_000);
    }
  }
}

const reconciling = keepRunning('Reconcile', async () => {
  // Start listening first: a wake-up that arrives during the run must not be lost.
  const next = idle(RECONCILE_MS);
  await control.reconcile();
  await next;
});

const canceling = keepRunning('Cancel', async () => {
  const next = idle(5_000);
  await control.applyCancellations();
  await next;
});

const syncing = keepRunning('GitHub', async () => {
  const next = idle(2_000);
  await github.step();
  await next;
});

const connecting = keepRunning('Domains', async () => {
  const next = idle(2_000);
  await domainCheck.step();
  await next;
});

const scheduling = keepRunning('Jobs', async () => {
  const next = idle(2_000);
  await jobs.step();
  await next;
});

const checking = keepRunning('Server check', async () => {
  await health.check();
  await sleep(HEALTH_MS, undefined, { signal });
});
const looking = keepRunning('App check', async () => {
  await appWatch.check();
  await sleep(config.alertAfterMs / 2, undefined, { signal });
});
const started = new EventEmitter();
const watching = keepRunning('Container events', async () => {
  // After a lost connection, look once: something may have started in between.
  started.emit('start');
  await containers.watchStarts((what) => {
    if (what === 'app') started.emit('start');
    // A new Traefik is not in the networks of the apps yet.
    else control.reconcile().catch((error: Error) => console.error('Connecting Traefik failed:', error.message));
  }, signal);
  await sleep(1_000, undefined, { signal });
});
const following = keepRunning('App logs', async () => {
  const timer = new AbortController();
  const stop = AbortSignal.any([timer.signal, signal]);
  const next = Promise.race([once(started, 'start', { signal: stop }), sleep(FOLLOW_MS, undefined, { signal: stop })]).catch(() => undefined);
  await telemetry.followNew();
  await next;
  timer.abort();
});
const measuring = keepRunning('Measurements', async () => {
  const next = sleep(MEASURE_MS, undefined, { signal });
  next.catch(() => undefined);
  await telemetry.measure();
  await next;
});
const pausing = keepRunning('Pausing', async () => {
  await pauser.step();
  await sleep(Math.min(60_000, config.pauseAfterMs / 4), undefined, { signal });
});
const builders = Array.from({ length: config.buildSlots }, (_, slot) =>
  keepRunning(`Build slot ${slot + 1}`, async () => {
    const next = idle(10_000);
    const job = await claimDeployment(db);
    if (job) await deploy({ config, db, containers, control, github, builder, notifier, signal }, job.project, job.deployment);
    else await next;
  }),
);

for (const name of ['SIGTERM', 'SIGINT'] as const) {
  process.once(name, () => {
    console.log('Stopping; apps keep running');
    shutdown.abort(new Error('The worker is stopping'));
  });
}

const dashboardServer = serveDashboard(config, db, containers, control);

await writeFile(READY_FILE, '');
console.log(`Worker ready: ${config.buildSlots} build slot(s), apps at *.${config.domain}`);

await Promise.all([reconciling, canceling, syncing, connecting, scheduling, checking, looking, watching, following, measuring, pausing, ...builders]);
dashboardServer.close();
session.release(true);
await pool.end();
process.exit(0);
