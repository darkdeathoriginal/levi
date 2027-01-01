import { DEPLOYMENT_STATES, PAUSE_CHOICES } from '@levi/core';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  date,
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
export const eventKind = pgEnum('github_event_kind', ['branch', 'pull', 'installation', 'other']);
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
  startCommand: text('start_command'),
  /** Folders of the live app that are kept between deployments. */
  storage: text('storage').array().notNull().default([]),
  nodeVersion: text('node_version'),
  healthPath: text('health_path').notNull().default('/'),
  memoryMb: integer('memory_mb').notNull().default(512),
  autoPromote: boolean('auto_promote').notNull().default(true),
  /** Whether visitors of the live version are counted. */
  analytics: boolean('analytics').notNull().default(false),
  /** What proves the password of the previews, never the password itself. Without it, they are open to everyone. */
  previewPassword: text('preview_password'),
  /** Which versions stop while nobody uses them. */
  pause: text('pause', { enum: PAUSE_CHOICES }).notNull().default('previews'),
  /** What is live. Promote and rollback only move this. */
  productionDeploymentId: text('production_deployment_id').references((): AnyPgColumn => deployments.id, {
    onDelete: 'set null',
  }),
  /** A requested promote or rollback. The worker carries it out, then clears it. */
  requestedDeploymentId: text('requested_deployment_id').references((): AnyPgColumn => deployments.id, {
    onDelete: 'set null',
  }),
  requestError: text('request_error'),
  /** Set while the GitHub App can reach the repository. Pushes to it then deploy by themselves. */
  githubRepoId: bigint('github_repo_id', { mode: 'number' }),
  githubInstallationId: bigint('github_installation_id', { mode: 'number' }),
  githubLinkedAt: time('github_linked_at'),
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
    /** For a pull request from a fork: "owner:branch". */
    branch: text('branch').notNull(),
    /** Which env vars it was made with. Only "production" can go live. */
    target: envTarget('target').notNull(),
    /** The pull request, if the code comes from a fork. */
    forkPull: integer('fork_pull'),
    /** Set when the branch or pull request was closed, so this no longer needs to run. */
    retiredAt: time('retired_at'),
    /** Set while it is stopped because nobody uses it. The next visitor starts it. */
    pausedAt: time('paused_at'),
    githubDeploymentId: bigint('github_deployment_id', { mode: 'number' }),
    /** The last state that GitHub was told. */
    githubState: text('github_state'),
    /** Null until checkout when the deployment was started from a branch name. */
    commitSha: text('commit_sha'),
    commitMessage: text('commit_message'),
    /** Null before the build, and again once the image was cleaned up. */
    image: text('image'),
    kind: text('kind', { enum: ['server', 'static'] }),
    /** Encrypted JSON of the env vars at creation, so later edits do not change old deployments. */
    envSnapshot: text('env_snapshot').notNull(),
    attempts: integer('attempts').notNull().default(0),
    error: text('error'),
    /** Someone asked to stop this deployment while it was in progress. The worker does it. */
    cancelRequestedAt: time('cancel_requested_at'),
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

/** Names of their own that projects are also served at. A name belongs to one project only. */
export const domains = pgTable(
  'domains',
  {
    host: text('host').primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** When a request for this name first arrived at this server. */
    connectedAt: time('connected_at'),
    /** What the last check found wrong. */
    problem: text('problem'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [index('domains_project').on(t.projectId)],
);

/** Addresses of live apps that Levi opens at certain times. */
export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    /** A cron expression with five parts, meant in this time zone. */
    schedule: text('schedule').notNull(),
    timeZone: text('time_zone').notNull(),
    nextRunAt: time('next_run_at'),
    /** Someone wants it to run now. The worker does it, then clears this. */
    requestedAt: time('requested_at'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (t) => [index('jobs_project').on(t.projectId), index('jobs_next').on(t.nextRunAt)],
);

export const jobRuns = pgTable(
  'job_runs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    /** Started by a person, not by the schedule. */
    isManual: boolean('is_manual').notNull(),
    startedAt: time('started_at').notNull(),
    finishedAt: time('finished_at'),
    /** Why it failed. */
    error: text('error'),
  },
  (t) => [index('job_runs_job').on(t.jobId, t.id)],
);

/** Pages that people looked at. Nothing in here says who they were. */
export const pageViews = pgTable(
  'page_views',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    at: time('at').notNull().defaultNow(),
    /** When the page was last known to be open. */
    seenAt: time('seen_at').notNull().defaultNow(),
    seconds: integer('seconds').notNull().default(0),
    /** The same code for the same visitor of one project on one day. */
    visitor: text('visitor').notNull(),
    path: text('path').notNull(),
    source: text('source'),
    country: text('country'),
    browser: text('browser').notNull(),
    system: text('system').notNull(),
    device: text('device').notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.id] }), index('page_views_project').on(t.projectId, t.at), index('page_views_at').on(t.at)],
);

/** Deleted when the day is over, and left out of backups. From then on, no visitor can be recognised. */
export const visitorKeys = pgTable('visitor_keys', {
  day: date('day').primaryKey(),
  key: text('key').notNull(),
});

/** What is wrong with the server right now. The worker adds and removes these. */
export const serverAlerts = pgTable('server_alerts', {
  id: text('id').primaryKey(),
  message: text('message').notNull(),
  since: time('since').notNull().defaultNow(),
});

/** Who may sign in. Everyone here can manage every project. */
export const allowedEmails = pgTable('allowed_emails', {
  email: text('email').primaryKey(),
  createdAt: time('created_at').notNull().defaultNow(),
});

// The next four tables belong to Better Auth, which decides their columns.

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: time('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('sessions_user').on(t.userId)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: time('access_token_expires_at'),
    refreshTokenExpiresAt: time('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('accounts_user').on(t.userId)],
);

export const verifications = pgTable(
  'verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: time('expires_at').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (t) => [index('verifications_identifier').on(t.identifier)],
);

/** The GitHub App Levi acts as, one per GitHub server. */
export const githubApps = pgTable('github_apps', {
  serverUrl: text('server_url').primaryKey(),
  appId: bigint('app_id', { mode: 'number' }).notNull(),
  slug: text('slug').notNull(),
  clientId: text('client_id').notNull(),
  /** Encrypted JSON: private key, webhook secret and client secret. */
  credentials: text('credentials').notNull(),
  /** Off unless asked for: GitHub mails everyone who follows the repository about each new comment. */
  pullComments: boolean('pull_comments').notNull().default(false),
  createdAt: time('created_at').notNull().defaultNow(),
});

/** What GitHub said has changed. Only which thing changed is kept: its state is read when it is handled. */
export const githubEvents = pgTable(
  'github_events',
  {
    /** GitHub's id of the delivery, which stays the same when it is sent again. */
    id: text('id').primaryKey(),
    serverUrl: text('server_url').notNull(),
    kind: eventKind('kind').notNull(),
    repoId: bigint('repo_id', { mode: 'number' }),
    /** The branch name or the pull request number. */
    subject: text('subject'),
    receivedAt: time('received_at').notNull().defaultNow(),
    handledAt: time('handled_at'),
    attempts: integer('attempts').notNull().default(0),
    nextTryAt: time('next_try_at').notNull().defaultNow(),
    error: text('error'),
  },
  (t) => [
    index('github_events_open')
      .on(t.receivedAt)
      .where(sql`${t.handledAt} is null`),
  ],
);

export const pullRequests = pgTable(
  'pull_requests',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    title: text('title').notNull(),
    author: text('author').notNull(),
    /** The branch of its deployments. */
    branch: text('branch').notNull(),
    isFork: boolean('is_fork').notNull(),
    isOpen: boolean('is_open').notNull(),
    commentId: bigint('comment_id', { mode: 'number' }),
    /** The comment as GitHub has it. */
    commentBody: text('comment_body'),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.number] })],
);
