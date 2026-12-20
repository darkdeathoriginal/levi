# Levi

A deployment platform for React and Next.js apps that runs on your own server. Give it a Git repository and it
builds the app, checks that it answers, and puts it at a URL. If a build or a start fails, the old version stays live.

Phase 1 is done: the whole path works locally, driven from the command line. See [PLAN.md](PLAN.md) for the rest.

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
pnpm levi deploy https://github.com/you/your-app --name shop
```

The app is then at `http://shop.localhost:8080`. Run `pnpm levi` for all commands: list, logs, env, promote, delete.

Repositories must be public for now. Private ones arrive with the GitHub App in phase 3.

| Address | Shows |
|---|---|
| `shop.localhost:8080` | Production |
| `shop-git-<branch>.localhost:8080` | The newest deployment of a branch |
| `shop-<id>.localhost:8080` | One deployment, while it is running |

Levi keeps production and the newest deployment of each branch running. Older ones stop, but the last five images stay,
so a rollback takes seconds.

## Settings

Put these in `infra/.env`, then run `pnpm stack:up` again.

| Name | Default | Meaning |
|---|---|---|
| `LEVI_BUILD_SLOTS` | 1 | Builds at the same time |
| `LEVI_BUILD_MEMORY_MB` | 4096 | Memory for all builds together. Set when the builder is first created; to change it later, run `docker rm -f buildx_buildkit_levi0` first |
| `LEVI_HTTP_PORT` | 8080 | Local port for the apps |
| `LEVI_DB_PORT` | 5544 | Local port for the database |

## Test

```powershell
pnpm test
```

```powershell
pnpm test:e2e
```

The first checks the rules in a second or two. The second deploys every app in `fixtures/` through the running stack;
it stops and restarts Levi's containers on the way, and only deletes projects whose name starts with `e2e-`.

## Where things are

| Path | Contents |
|---|---|
| `packages/core` | Rules without side effects: detection, Dockerfile, names, routes, promotion, encryption |
| `packages/db` | Tables, migrations, queries |
| `apps/worker` | The only process with Docker access: builds, starts, switches, repairs |
| `infra` | Docker Compose files and local secrets |
| `fixtures` | Small apps for the tests |

After changing `packages/db/src/schema.ts`, run `pnpm db:generate`. The worker applies migrations when it starts.

## Stop

`pnpm stack:down` stops Levi but leaves deployed apps and the builder running, by design. They are the containers named
`levi-app-*` and `buildx_buildkit_levi0`. Delete the projects first if you want the apps gone.
