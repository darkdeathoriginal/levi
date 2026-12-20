import { DEPLOYMENT_STATES } from '@levi/core';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const time = (name: string) => timestamp(name, { withTimezone: true });

export const deploymentState = pgEnum('deployment_state', DEPLOYMENT_STATES);
export const envTarget = pgEnum('env_target', ['production', 'preview']);

export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  repoUrl: text('repo_url').notNull(),
  productionBranch: text('production_branch').notNull().default('main'),
  rootDir: text('root_dir').notNull().default(''),
  installCommand: text('install_command'),
  buildCommand: text('build_command'),
  outputDir: text('output_dir'),
  nodeVersion: text('node_version'),
  healthPath: text('health_path').notNull().default('/'),
  memoryMb: integer('memory_mb').notNull().default(512),
  autoPromote: boolean('auto_promote').notNull().default(true),
  /** What is live. Promote and rollback only move this. */
  productionDeploymentId: text('production_deployment_id').references((): AnyPgColumn => deployments.id, {
    onDelete: 'set null',
  }),
  /** A requested promote or rollback. The worker carries it out, then clears it. */
  requestedDeploymentId: text('requested_deployment_id').references((): AnyPgColumn => deployments.id, {
    onDelete: 'set null',
  }),
  requestError: text('request_error'),
  /** Set to delete the project: the worker removes its containers and images, then the row. */
  deletedAt: time('deleted_at'),
  createdAt: time('created_at').notNull().defaultNow(),
});

/** Queued rows are the build queue, so a deployment and its job can never disagree. */
export const deployments = pgTable(
  'deployments',
  {
    id: text('id').primaryKey(),
    number: bigserial('number', { mode: 'number' }).notNull().unique(),
    projectId: uuid('project_id')
      .notNull()
      .references((): AnyPgColumn => projects.id, { onDelete: 'cascade' }),
    state: deploymentState('state').notNull().default('queued'),
    branch: text('branch').notNull(),
    /** Null until checkout when the deployment was started from a branch name. */
    commitSha: text('commit_sha'),
    commitMessage: text('commit_message'),
    image: text('image'),
    kind: text('kind', { enum: ['server', 'static'] }),
    /** Encrypted JSON of the env vars at creation, so later edits do not change old deployments. */
    envSnapshot: text('env_snapshot').notNull(),
    attempts: integer('attempts').notNull().default(0),
    error: text('error'),
    createdAt: time('created_at').notNull().defaultNow(),
    startedAt: time('started_at'),
    finishedAt: time('finished_at'),
  },
  (t) => [
    index('deployments_project').on(t.projectId, t.number),
    index('deployments_queue')
      .on(t.number)
      .where(sql`${t.state} = 'queued'`),
  ],
);

export const buildLogChunks = pgTable(
  'build_log_chunks',
  {
    deploymentId: text('deployment_id')
      .notNull()
      .references(() => deployments.id, { onDelete: 'cascade' }),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    text: text('text').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.deploymentId, t.seq] })],
);

export const envVars = pgTable(
  'env_vars',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    target: envTarget('target').notNull(),
    name: text('name').notNull(),
    value: text('value').notNull(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.target, t.name] })],
);
