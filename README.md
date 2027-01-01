# Levi

[![Tests](https://github.com/darkdeathoriginal/levi/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/darkdeathoriginal/levi/actions/workflows/test.yml)

Named after Levi Ackerman from Attack on Titan: fast, precise, and he leaves everything clean.

A deployment platform for React, Next.js and Node apps that runs on your own server. Give it a Git repository and it
builds the app, checks that it answers, and puts it at a URL. If a build or a start fails, the old version stays live.

It deploys from GitHub, gives every pull request a preview, and shows each app's logs and metrics. To run it on a server,
see [SERVER.md](SERVER.md). How it works inside, and what could come next, is in [PLAN.md](PLAN.md).

> **Only deploy code that you trust.** Levi controls Docker on its server, which is close to having root there. It is made
> for one person or one team, not for running the code of strangers. [SECURITY.md](SECURITY.md) says what is protected and
> what is not.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/project-dark.png">
  <img alt="A project in the dashboard: its address, the live version, figures of the last 24 hours and recent deployments" src="docs/screenshots/project-light.png">
</picture>

| Metrics | Analytics | Logs |
|---|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/metrics-dark.png"><img alt="Graphs of requests, server errors, response time and processor for all projects" src="docs/screenshots/metrics-light.png"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/analytics-dark.png"><img alt="Visitors and page views of the last 7 days, with the most visited pages and where people came from" src="docs/screenshots/analytics-light.png"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/logs-dark.png"><img alt="What an app prints, live, with errors marked in red" src="docs/screenshots/logs-light.png"></picture> |

The projects and figures in these pictures are made up.

## Start

You need Docker, Node 22.18 or newer, and pnpm.

```powershell
pnpm install
pnpm stack:up
```

The first start creates `infra/.env` and `infra/secrets/master.key`. The key encrypts every env var: without it, stored
values cannot be read again.

## Use

```powershell
pnpm levi login you@example.com
```

This allows the address and prints a link that signs you in to the dashboard at `http://levi.localhost:8080`. The link
works once, for 10 minutes. There you can add a project, follow its build, set variables, roll back and cancel.

The command line can do the same. Run `pnpm levi` for all commands:

```powershell
pnpm levi deploy https://github.com/you/your-app --name shop
```

The app is then at `http://shop.localhost:8080`.

| Address | Shows |
|---|---|
| `shop.localhost:8080` | Production |
| `shop-git-<branch>.localhost:8080` | The newest deployment of a branch |
| `shop-<id>.localhost:8080` | One deployment, while it is running |

Levi keeps production and the newest deployment of each branch running. Older ones stop, but the last five images stay,
so a rollback takes seconds.

When a download fails because of a network problem, such as the code from GitHub, a base image or a package, Levi waits 10
seconds and tries again, then once more after 30. The build log shows it. Your own build command is never repeated by itself,
because it could change something elsewhere, such as a database.

## GitHub

Open **GitHub** in the dashboard and press **Connect GitHub**. GitHub shows what the new app may do; after you create it,
choose the repositories. No keys have to be copied. From then on:

- A push to the production branch goes live, and a push to any other branch gets a preview.
- A pull request shows the state of its preview, with a button that opens it. Closing it removes the preview.
- Levi can also write the address into a comment. That is off, because GitHub sends a mail about each new comment; turn it
  on under **Pull request comments** on the GitHub page.
- Code from a fork waits until someone presses **Approve and build**. Read the changes first: the build runs on your
  server with the project's preview variables. The approval is for one commit.
- Private repositories work.

Previews use the preview variables, so they cannot be made live. Merge the code instead.

Everyone who has the address of a preview can open it. To change that, set a **Preview password** in the project's settings.
Visitors then enter it once for each preview address, and stay in for 30 days or until you change it. Everything at these
addresses is locked, so other services, such as payment webhooks, cannot reach a preview either. The live version and its
domains stay open.

On your own computer, GitHub cannot reach Levi. Levi then asks GitHub for news every ten seconds, so no tunnel is needed.
Preview links in comments only open on the computer that runs Levi. If GitHub does not accept the placeholder address
`https://levi.invalid/webhook` for the app, set `LEVI_WEBHOOK_URL` to an address of yours that is public.

## Jobs

A job opens an address of the live app at certain times, for example `/api/cleanup` every night at 3:00. Add it under
**Jobs** in the project's settings: every few minutes, hour, day or week, or with a cron expression. There you also see the
last runs, and **Run now** tries a job at once.

- A job has worked if the app answers with a status from 200 to 299 within 10 minutes. `LEVI_JOB_TIMEOUT_SECONDS` in
  `infra/.env` changes that time. If a job fails, you get an [alert](SERVER.md#alerts).
- Others can open the address too. To keep them out, add a production variable `CRON_SECRET` and deploy. Levi then sends
  `Authorization: Bearer <its value>`, as Vercel does, and the app can turn away everyone else.
- A job that is still running is not started a second time. If Levi was stopped when a job was due, the job runs once as
  soon as Levi is back.
- A new version replaces the old one after 10 seconds, and that also ends a job that is still running in it.

## Pausing

A preview stops after 30 minutes without visitors, which frees its memory. The next visitor starts it again, waits a few
seconds, and then gets the page they asked for. Under **Pause when nobody uses it** in the project's settings you can have
the live version pause as well, or nothing at all. The dashboard shows **Paused** and has a button to start it.

- Someone with an open connection counts as a visitor, for example in a game with WebSockets.
- A job starts a paused app first. Levi's own checks do not start it, and a paused app causes no alert.
- Plain files, such as a Vite app, are never paused, because they need almost no memory.
- Do not pause a live version that works on its own, such as a bot or a timer, or that keeps something only in memory.
  Other services that call it, such as payment webhooks, have to wait for the start and may give up.
- If the start takes longer than 20 seconds, visitors see a page that opens the app once it is ready.

`LEVI_PAUSE_AFTER_SECONDS` in `infra/.env` changes the 30 minutes.

## Logs and metrics

**Logs** shows what an app prints, a few seconds after it happens. Search finds text anywhere in a line, in any case. Lines
from the error output are marked, and **Errors only** shows nothing else. Build logs are on the page of each deployment.

**Metrics** shows requests, server errors, response times, processor and memory, for production or for one deployment.
"Server errors" are answers with status 500 and above. 100% processor is one full core, which is also an app's limit.

Logs are kept for 7 days and at most 5 GB, metrics for 30 days. Deleting a project deletes both.

## Analytics

**Analytics** counts the visitors of an app: what they look at, where they come from, their countries and devices, and how
many are there right now. Turn it on for a project, add the line it shows to the app's HTML, and deploy:

```html
<script defer src="/_levi/script.js"></script>
```

The app's own address serves the script, so an app cannot use the paths `/_levi/script.js` and `/_levi/view` itself. It uses
no cookies and stores no IP addresses. A visitor gets a code that is only the same within one day (in UTC), so someone who
comes back later counts again. Addresses are kept without what follows "?". Only the live version is counted. Countries are
only known behind Cloudflare.

Page views are in Levi's database, so they are in its backups, and are kept for 90 days.

## People

Everyone who may sign in can manage every project. `pnpm levi users` lists them, and `pnpm levi revoke <email>` takes
access away at once, including open sessions.

Once GitHub is connected, the sign-in page also offers "Continue with GitHub". People still need to be allowed first, with
`pnpm levi login`. To use a separate OAuth app for this, put its `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in
`infra/.env`; its callback URL is `http://levi.localhost:8080/api/auth/callback/github`.

## Settings

Put these in `infra/.env`, then run `pnpm stack:up` again.

| Name | Default | Meaning |
|---|---|---|
| `LEVI_BUILD_SLOTS` | 1 | Builds at the same time |
| `LEVI_BUILD_MEMORY_MB` | 4096 | Memory for all builds together. Set when the builder is first created; to change it later, run `docker rm -f buildx_buildkit_levi0` first |
| `LEVI_BUILDER_IDLE_SECONDS` | 300 | How long the build service stays on after a build. It takes about 70 MB while it is on |
| `LEVI_DISK_WARN_PERCENT`, `LEVI_DISK_STOP_PERCENT` | 85, 95 | When Levi warns about the disk, and when it stops building |
| `LEVI_ALERT_URL` | None | A Slack or Discord webhook for [alerts](SERVER.md#alerts) |
| `LEVI_TELEGRAM_TOKEN`, `LEVI_TELEGRAM_CHAT` | None | The same for Telegram: the token of a bot, and the number of the chat |
| `LEVI_ALERT_AFTER_SECONDS` | 120 | How long an app has to be down before Levi warns |
| `LEVI_PAUSE_AFTER_SECONDS` | 1800 | How long nobody may use an app before it is [paused](#pausing) |
| `LEVI_LOG_DAYS`, `LEVI_LOG_SPACE` | 7, 5GB | How long app logs are kept, and how much space they may use |
| `LEVI_METRICS_DAYS` | 30 | How long metrics are kept |
| `LEVI_ANALYTICS_DAYS` | 90 | How long page views are kept |
| `LEVI_HTTP_PORT` | 8080 | Local port for the dashboard and the apps |
| `LEVI_DASHBOARD_URL` | `http://levi.localhost:8080` | Public address of the dashboard |
| `LEVI_WEBHOOK_URL` | From the dashboard address | Where GitHub sends events, if it differs |
| `LEVI_GITHUB_URL`, `LEVI_GITHUB_API_URL` | github.com | For a GitHub Enterprise server |
| `LEVI_DB_PORT` | 5544 | Local port for the database |

### If Docker Desktop freezes

Docker Desktop sends what the worker asks Docker from its virtual machine to Windows and back, and older versions can get
stuck there under load: every `docker` command then hangs. Add this line to `infra/.env` to use the direct way, and run
`pnpm stack:up` again. It is for Docker Desktop only.

```
LEVI_DOCKER_SOCKET=/var/run/docker.sock.raw
```

To get a frozen Docker Desktop going again, quit it, run `wsl --shutdown`, and start it.

## Test

```powershell
pnpm test
```

```powershell
pnpm test:e2e
```

The first checks the rules in a few seconds. The second deploys every app in `fixtures/` through the running stack and
uses the dashboard in Chrome, which must be installed. It stops and restarts Levi's containers on the way, and only
deletes projects whose name starts with `e2e-`. Add `dashboard`, `github`, `telemetry`, `server` or `deploy.e2e` to run
one part.
The GitHub part uses a simulated GitHub and leaves a real connection alone.

GitHub runs `pnpm typecheck` and `pnpm test` for every push to `main` and every pull request, but not `pnpm test:e2e`.

`pnpm dev:web` runs the dashboard with hot reload at `http://localhost:3100`, against the same database. To sign in there,
set `LEVI_DASHBOARD_URL` to that address when you run `pnpm levi login`.

## Where things are

| Path | Contents |
|---|---|
| `packages/core` | Rules without side effects: detection, Dockerfile, names, routes, promotion, encryption |
| `packages/db` | Tables, migrations, queries |
| `packages/github` | GitHub client, webhook checks, pull request comment |
| `packages/telemetry` | Reads and stores app logs and metrics |
| `packages/auth` | Sign-in, shared by the dashboard and the command line |
| `apps/web` | The dashboard. It only writes to the database |
| `apps/worker` | The only process with Docker access: builds, starts, switches, repairs |
| `apps/cli` | The `pnpm levi` commands |
| `infra` | Docker Compose files and local secrets. `infra/server` has the scripts for a server, `infra/monitor` watches it from outside |
| `fixtures` | Small apps for the tests |

After changing `packages/db/src/schema.ts`, run `pnpm db:generate`. The worker applies migrations when it starts.

## Stop

`pnpm stack:down` stops Levi but leaves deployed apps and the builder running, by design. They are the containers named
`levi-app-*` and `buildx_buildkit_levi0`. Delete the projects first if you want the apps gone.

## License

[MIT](LICENSE)
