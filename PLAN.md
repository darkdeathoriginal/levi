# Levi: a self-run deployment platform for React and Next.js

## Context

Levi lets you and your team connect a GitHub repo, push, and get a running app at a URL, with live build logs, env vars, instant rollback, PR previews, runtime logs and metrics.

Decisions made:

| Question | Choice | What it means for the design |
|---|---|---|
| Who deploys | You and your team | Docker isolation with limits is enough; no billing or microVMs |
| Where apps run | One Linux VPS | No scheduler, no image registry, no Kubernetes |
| Backend | TypeScript | One pnpm workspace with shared types |
| Extra v1 features | PR previews, logs and metrics | Custom domains came right after; a CLI comes later |

### What the earlier prototype (`../vercel-new`) teaches us

It clones and builds, but never starts or serves the finished app: a "ready" URL is only a path. These are the problems to avoid:

| Prototype (`src/lib/builder.js`, `auth.js`) | Levi |
|---|---|
| Builds on the host with `shell: true`; branch and repo URL reach a shell | Builds in BuildKit; commands run from argument arrays, never a shell string |
| Passes the platform's whole `process.env` to the build | The build sees only that project's env vars |
| Shared repo folder per project, so parallel builds collide | A fresh checkout of one exact commit per deployment |
| Builds inside the web process, so a restart loses the job | A separate worker with a durable queue |
| Env vars stored as plain JSON | Encrypted at rest |
| Hard-coded fallback JWT secret | Refuses to start without secrets |
| Rewrites the whole log on every line | Append-only log chunks |

The dashboard layout (project list, project page, deployment log page, settings) is a good reference. The backend should be written fresh.

## Architecture

```
 GitHub --webhook--> Traefik (80/443, wildcard TLS)
                       |-- levi.example.com ------> web (Next.js: dashboard, API, webhooks, SSE)
                       |-- *.apps.example.com ----> one container per live deployment
                                                        ^
   web <--> Postgres (data + job queue) <--> worker ----| docker: build, run, stop, health check
                                               |
                                               |--> Traefik route files
                                               |--> VictoriaLogs / VictoriaMetrics
```

| Part | Choice | Reason |
|---|---|---|
| Dashboard and API | Next.js, Tailwind | One app to run; no separate API until a CLI needs one |
| Worker | Node 22 + TypeScript | The **only** process with Docker access |
| Database | Postgres + Drizzle | |
| Queue | The `deployments` table itself | A queued row is the job, so the two can never disagree after a crash. No Redis or queue library |
| Sign-in | Better Auth: GitHub, or a one-time link from the command line; email allowlist | No passwords to store, and it works before GitHub is set up |
| Proxy | Traefik v3, file provider | Built-in wildcard certificates (DNS-01) and request metrics; does not need the Docker socket |
| Logs / metrics | VictoriaLogs / VictoriaMetrics | Each is one container with built-in retention. The worker collects for both, so nothing else needs Docker access |

Two Docker networks: `control` (Postgres, web, worker, logs, metrics) and `apps` (deployed apps). Only Traefik joins both, so a deployed app cannot reach the database.

**Server:** start with 4 vCPU, 8 GB RAM and 80 GB+ disk. Next.js builds are the memory peak, so run one build at a time with a memory cap.

**Domains:** a wildcard DNS record `*.apps.example.com` and an API token for the DNS provider.

## How a deployment works

1. **Trigger.** Webhook signature is checked and the delivery ID recorded, so repeats are ignored. An event only says what changed; Levi then reads the current state from GitHub, so late or reordered events do no harm. It also fetches events GitHub could not deliver, which covers downtime and computers GitHub cannot reach. A row is created as `queued`. A newer commit on the same branch cancels older queued ones.
2. **Checkout.** The exact commit is fetched with a short-lived GitHub App token.
3. **Detect.** Lockfile picks npm, pnpm, yarn or bun. `package.json` and config pick the framework. Project settings can override root directory, install, build, output, start command and Node version.
4. **Build.** A generated Dockerfile, with cache mounts for the package store and `.next/cache`. Env vars arrive as a BuildKit secret, so they are not stored in image layers.
5. **Start.** New container next to the old one: non-root, all capabilities dropped, memory/CPU/process limits, no published ports.
6. **Health check.** Wait for an HTTP response. On failure, the old version keeps serving and the deployment is marked `failed`.
7. **Switch.** Write the Traefik route to a temp file, then rename it into place. The old container gets time to finish requests, then stops.

States: `queued -> building -> starting -> ready`, or `failed` / `canceled`. Code from a fork starts as `waiting`.

An answer of 500 or above counts as unhealthy. The path is `/` unless the project sets another.

Production and the newest deployment of each branch keep running. Older ones stop; their last five images stay for rollback.

### What each app type becomes

| Detected | Image contents |
|---|---|
| Next.js (default) | `standalone` server, plus `public` and `.next/static` |
| Next.js with `output: 'export'` | Static server; `.html` clean URLs and `404.html` |
| Vite / Create React App | Static server with fallback to `index.html` |
| Only a `start` script, or a start command in the settings | The whole project; runs that command without npm |

Standalone output is switched on with `NEXT_PRIVATE_STANDALONE=1`, so users don't edit their config. This is in the published source of every version I checked (Next 13.5, 14.2, 15.5, 16.2, 16.4, 16.5), and a project's own `output` setting still wins. It is a private flag, so a fixture app per major version guards it in CI, with `next start` as the fallback.

### Rules that are easy to get wrong

- **Production is a pointer.** `projects.production_deployment_id` decides what is live. Promote and rollback only move the pointer.
- **Stored data has one user.** An app with lasting folders stops before its next version starts, and comes back if that fails. Only the live version gets the folders.
- **App files are read in isolation.** The dashboard asks the worker for a page of a SQLite table. The worker reads it in a container without a network that only has the app's folders, opens it read-only and stops after 4 seconds. Nothing is kept.
- **Visitors stay unknown.** A visitor's code is made from the IP address, the browser and a random key. The key is deleted after the day and is in no backup, so a code cannot be traced back. The dashboard receives page views, because the worker controls Docker and should not be reachable from outside. Traefik lets only two exact paths of it through at the addresses of apps.
- **Checks are not visitors.** The worker asks each live app once a minute whether it is well. It uses an entrance of Traefik that only Docker's networks reach, with a service of its own, so these requests are not in the metrics.
- **Slow builds must not win.** A deployment goes live only if it is newer than the current one.
- **Rollback sticks.** After a rollback, automatic promotion pauses until someone turns it back on. Otherwise the next push undoes it.
- **Env vars are snapshotted per deployment.** `NEXT_PUBLIC_*` values are baked in at build time, so changing one needs a redeploy, and the UI says so.
- **Fork PRs never build automatically.** They could read your preview secrets. They wait for an approval click, which counts for one commit, and they get build caches of their own.
- **Previews cannot go live.** They were built with the preview variables; merging builds the code again for production.
- **A lost image is not a lost app.** If an image is missing, as after a restore on a new server, its commit is built again.
- **The worker reconciles.** At start-up and every minute it compares the database with running containers (found by label) and fixes differences. This covers reboots and crashes.

## URLs

| Kind | Example |
|---|---|
| Production | `shop.apps.example.com` |
| One deployment, while it is running | `shop-k3f9a2b7.apps.example.com` |
| Latest on a branch | `shop-git-new-cart.apps.example.com` |

Names are cut to the 63-character DNS label limit with a short hash. Previews send `X-Robots-Tag: noindex` and can have a password per project.

## Data model

Built: `projects` (repo, branch, build settings, lasting folders, production pointer, auto-promote flag), `deployments` (commit, branch, state, image, env snapshot, timings), `build_log_chunks` (deployment, sequence, text), `env_vars` (encrypted value; production or preview), `domains` (name, project, since when it leads here, what is wrong), `page_views` and `visitor_keys` (analytics), `allowed_emails`, and the sign-in tables `users`, `sessions`, `accounts` and `verifications`.

For GitHub: `github_apps` (encrypted keys), `github_events` (which branch or pull request changed), `pull_requests`.

Later: `audit_log`. All other hostnames are worked out from the deployments, so they need no table.

Env values use AES-256-GCM, with the key in a file on the server and outside the database. Losing that key makes the values unrecoverable, so it needs its own backup.

## Repository layout

```
apps/web/            dashboard, API routes, GitHub webhook, SSE log stream
apps/worker/         queue consumers, reconcile loop, log and metric shipping
apps/cli/            local command line
packages/auth/       sign-in, shared by web and cli
packages/db/         Drizzle schema, migrations, queries
packages/core/       state machine, framework detection, Dockerfile templates, naming, crypto
packages/github/     GitHub App auth, deployments API, PR comment
fixtures/            next13..next16, next-export, monorepo, vite, cra, node-server, broken-build, crash-on-start
infra/               compose.yml, compose.dev.yml, compose.prod.yml, init.ts; server/ with install, update, backup, restore, data, levi
```

`packages/core` has no Docker or database calls, so the rules above are fast to unit test.

## Build order

Each phase ends with something you can use.

**Phase 1 (done): one app, end to end, locally.** Workspace, schema, worker, build, run, health check and Traefik route at `*.localhost`. Triggered by a script with a public repo URL.
*Done when:* every working fixture opens in a browser; `broken-build` and `crash-on-start` fail cleanly while the old version keeps serving.

**Phase 2 (done): dashboard.** Sign-in, create project, deploy button, live build logs (SSE that resumes after a dropped connection), cancel, env vars, promote and rollback.
*Done when:* the full cycle works without a terminal.

**Phase 3 (done, against a simulated GitHub): GitHub and previews.** GitHub App, deploy on push, preview per branch, deployment status and one self-updating PR comment, fork approval, clean-up when a PR closes.
*Done when:* opening a PR gives a working link, and closing it removes the container.

**Phase 4 (built, still to be run on a real server): the VPS.** Bootstrap script (Docker, firewall, secrets), wildcard TLS, nightly database backup, image and cache clean-up, disk-space alert.
*Done when:* a push reaches a real HTTPS URL, the server survives a reboot, and a backup has been restored successfully once.

**Phase 5 (done): logs and metrics.** Searchable runtime logs with live tail; CPU, memory, request rate, errors and p95 latency per deployment, and for all projects together. Retention: 7 days for logs, 30 for metrics, with a disk cap.
*Done when:* an error thrown in a deployed app is findable in the dashboard within seconds.

**Phase 6 (done): analytics.** Visitors, page views, sources, countries and devices, for each project and for all together, without cookies.

**After that (done):** copies of the backups in Google Drive, and alerts for failed versions and for apps that are down or keep crashing.

**Later:** idle previews that sleep and wake on request, CLI deploys, cron jobs, monorepo polish, more servers (this needs a registry and a scheduler).

## Updating

- **Your apps:** push, or press Redeploy. The new version runs before the old one stops, unless the app has lasting folders.
- **Levi itself:** pull, rebuild the control containers, run migrations. Deployed apps are outside Levi's compose project, so they keep serving. Restarting Traefik is the one exception and causes a brief gap.

## Verification

- **Unit:** detection, naming, state changes, "newest wins", rollback pause, encryption.
- **Integration (real Docker):** build and run every fixture; check an SSR page, a static asset, an API route, image optimisation and a client-side route refresh.
- **Stored data:** switch, fail, roll back and kill the worker mid-switch; the data stays and two versions never use it at once.
- **Zero downtime:** send constant requests during a deploy and a rollback; expect no failed requests.
- **Recovery:** kill the worker mid-build and reboot the host; the state must settle correctly.
- **Security:** secrets absent from `docker history` and image files; an app container cannot reach Postgres; unsigned webhooks are rejected; hostile branch names do nothing.

## Known limits

- One server is one point of failure: if the VPS is down, everything is down.
- No global edge network. A CDN such as Cloudflare in front helps with static files.
- Docker access is close to root on the host. That is acceptable for trusted team code only; opening Levi to strangers needs gVisor or Firecracker first.
- Next.js's on-disk cache starts empty with each deployment.

## Before starting

1. **Remove `NODE_TLS_REJECT_UNAUTHORIZED=0`** from your Windows user environment variables. It turns off certificate checks for every Node program you run, including npm and the GitHub calls Levi will make.
2. **Move the code out of OneDrive**, for example to `C:\dev\levi`. Syncing `node_modules` and build output is slow and can lock files.
3. **Update and start Docker Desktop.** The installed client is 20.10 (2022), and the engine did not answer when checked.
4. **For phase 4:** a domain, a DNS provider API token, and a VPS.
