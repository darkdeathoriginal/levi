import type { BuildPlan } from './detect.ts';
import { shellQuote } from './env.ts';
import { folderPath } from './storage.ts';
import { APP_PORT } from './routes.ts';

/** Folder that Levi adds to the checkout. The Dockerfile moves it out of the app before installing. */
export const SUPPORT_DIR = '.levi-build';

export type RuntimeKind = 'server' | 'static';

const run = (command: string, mounts: string[]) =>
  ['RUN', ...mounts.map((m) => `--mount=${m}`), JSON.stringify(['sh', '-c', command])].join(' ');

const installTools = (tools: string[], mount = '') =>
  tools.length ? `RUN ${mount}${JSON.stringify(['npm', 'install', '--global', '--force', '--cache', '/tmp/npm', ...tools])}` : '';

const inApp = (dir: string) => (dir ? `/app/${dir}` : '/app');

export interface DockerfileOptions {
  projectId: string;
  heapMb: number;
  /** Code from a fork gets caches of its own, so it cannot leave anything behind for a production build. */
  isFork?: boolean;
  /** Folders of the app that the server must be able to write to, also when they are not in the repository. */
  storage?: readonly string[];
}

/**
 * Commands use the JSON form, so nothing from a repository or a project setting can add Dockerfile
 * instructions. Env vars come from a secret mount and never become part of an image layer.
 */
export function renderDockerfile(plan: BuildPlan, options: DockerfileOptions): string {
  const scope = options.isFork ? `fork-${options.projectId}-` : '';
  const secret = 'type=secret,id=env';
  const downloads = `type=cache,id=levi-${scope}${plan.packageManager}-${plan.nodeMajor},target=/levi-cache`;
  const nextCache = `type=cache,id=levi-${scope}next-${options.projectId},target=${inApp(plan.rootDir)}/${plan.outputDir}/cache,sharing=locked`;
  const loadEnv = 'set -e\n. /run/secrets/env';
  // A start script may call these; npm and yarn are part of the Node image. pnpm must not install again at start.
  const isServer = plan.framework === 'node';
  const runtimeTools = isServer && ['pnpm', 'bun'].includes(plan.packageManager) ? plan.tools : [];
  // The PATH is like npm's, so that a script can name the commands of its dependencies. Bash, because it turns
  // into the last command, which then gets the signal to stop. Debian's sh would stay in between and swallow it.
  const start = plan.startCommand
    ? [`PATH="$PWD/node_modules/.bin:/srv/node_modules/.bin:$PATH" bash --posix -c ${shellQuote(plan.startCommand)}`]
    : [];

  const folders = (options.storage ?? []).map((folder) => folderPath(plan.rootDir, folder));
  // Such a server may also make new folders next to its code, as it could anywhere else.
  if (isServer) folders.unshift('/srv', ...(plan.rootDir ? [folderPath(plan.rootDir, '')] : []));

  const build = [
    loadEnv,
    `export NODE_OPTIONS="\${NODE_OPTIONS:---max-old-space-size=${options.heapMb}}"`,
    // A committed "out" folder must not look like the result of this build.
    ...(plan.framework === 'next' ? ['rm -rf out', 'export NEXT_PRIVATE_STANDALONE=1'] : []),
    // Create React App turns every lint warning into an error when CI is set.
    ...(plan.framework === 'cra' ? ['export CI=false'] : []),
    plan.buildCommand,
  ].join('\n');

  return `FROM node:${plan.nodeMajor}-bookworm AS build
ENV CI=true NEXT_TELEMETRY_DISABLED=1 npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false npm_config_fetch_timeout=600000 pnpm_config_fetch_timeout=600000
ENV npm_config_cache=/levi-cache/npm npm_config_store_dir=/levi-cache/pnpm pnpm_config_store_dir=/levi-cache/pnpm YARN_CACHE_FOLDER=/levi-cache/yarn BUN_INSTALL_CACHE_DIR=/levi-cache/bun
${installTools(plan.tools)}
WORKDIR /app
COPY . .
RUN ["mv", "/app/${SUPPORT_DIR}", "/levi"]
WORKDIR ${inApp(plan.installDir)}
ARG LEVI_ENV_HASH
${run(`${loadEnv}\nunset NODE_ENV\n${plan.installCommand}`, [secret, downloads])}
WORKDIR ${inApp(plan.rootDir)}
ARG LEVI_DEPLOYMENT_ID
${plan.buildCommand ? run(build, plan.framework === 'next' ? [secret, nextCache] : [secret]) : ''}
RUN --mount=${downloads} ${JSON.stringify(['sh', '/levi/assemble.sh', plan.framework, plan.rootDir, plan.outputDir, ...start])}

FROM scratch AS meta
COPY --from=build /out/meta/ /

FROM node:${plan.nodeMajor}-bookworm-slim AS server
# Prisma's own programs need it, and the slim image has none. First, so that all apps share this layer.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1${isServer ? ' pnpm_config_verify_deps_before_run=false' : ''}
${installTools(runtimeTools, '--mount=type=tmpfs,target=/tmp/npm ')}
WORKDIR /srv
COPY --from=build --chown=node:node /out/server/ /srv/
${folders.length ? `RUN ${JSON.stringify(['install', '-d', '-o', 'node', '-g', 'node', ...folders])}` : ''}
COPY --from=build /out/meta/start.sh /levi/start.sh
USER node
EXPOSE ${APP_PORT}
CMD ["sh", "/levi/start.sh"]

FROM nginxinc/nginx-unprivileged:stable-alpine AS static
COPY --from=build /out/meta/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /out/site/ /usr/share/nginx/html/
EXPOSE ${APP_PORT}
`;
}

export const DOCKERIGNORE = `.git
**/node_modules
**/.next
`;

/** Runs inside the build image and sorts the result into /out, whatever the framework produced. */
const ASSEMBLE_SH = `set -eu
framework=$1 root=$2 output=$3
mkdir -p /out/meta /out/server /out/site
cd "/app\${root:+/$root}"

static() {
  if [ ! -d "$1" ]; then
    echo "The build finished, but its output folder '$1' does not exist. Check the output directory setting." >&2
    exit 1
  fi
  cp -a "$1/." /out/site/
  chmod -R a+rX /out/site
  cp "/levi/$2.conf" /out/meta/nginx.conf
  printf static > /out/meta/kind
}

start() {
  printf "cd '%s' && exec env %s\\n" "$1" "$2" > /out/meta/start.sh
  printf server > /out/meta/kind
}

if [ "$framework" = node ]; then
  # Everything is kept: only the app knows what its server needs.
  cp -a /app/. /out/server/
  start "/srv\${root:+/$root}" "$4"
elif [ "$framework" != next ]; then
  static "$output" spa
elif [ -d "$output/standalone" ]; then
  cp -a "$output/standalone/." /out/server/
  # In a monorepo the server sits under the app's own path.
  if [ -n "$root" ] && [ -f "/out/server/$root/server.js" ]; then
    dir="/$root"
  elif [ -f /out/server/server.js ]; then
    dir=""
  else
    echo "Next.js produced a standalone build without server.js" >&2
    exit 1
  fi
  mkdir -p "/out/server$dir/$output"
  cp -a "$output/static" "/out/server$dir/$output/static"
  if [ -d public ]; then
    rm -rf "/out/server$dir/public"
    cp -a public "/out/server$dir/public"
  fi
  # Before version 15, a standalone build lacks sharp and serves images without optimising them.
  env=
  if [ ! -d /out/server/node_modules/sharp ] && [ "$(node -p 'parseInt(require("next/package.json").version)')" -lt 15 ]; then
    npm install --prefix /out/server/.levi --no-save --no-package-lock --loglevel=error sharp@0.33.5
    env="NEXT_SHARP_PATH=/srv/.levi/node_modules/sharp "
  fi
  start "/srv$dir" "\${env}node server.js"
elif [ -d out ]; then
  static out export
else
  # No standalone build: run the whole project instead.
  cp -a /app/. /out/server/
  start "/srv\${root:+/$root}" "node node_modules/next/dist/bin/next start -H 0.0.0.0 -p ${APP_PORT}"
fi
`;

const nginx = (locations: string) => `server {
  listen ${APP_PORT};
  root /usr/share/nginx/html;
  absolute_redirect off;
  server_tokens off;
  gzip on;
  gzip_vary on;
  gzip_types text/css text/plain application/javascript application/json application/manifest+json image/svg+xml;
  add_header Cache-Control "public, max-age=0, must-revalidate";

  location = /__levi/health {
    access_log off;
    return 200 "ok";
  }
${locations}}
`;

/** One page app: unknown paths get index.html, but a missing asset is still a 404. */
const SPA_CONF = nginx(`  location ~ ^/(assets|static)/ {
    try_files $uri =404;
    add_header Cache-Control "public, max-age=31536000, immutable";
  }
  location / {
    try_files $uri $uri/index.html /index.html;
  }
`);

/** Next.js export: /about is about.html, and unknown paths get 404.html with a real 404 status. */
const EXPORT_CONF = nginx(`  error_page 404 /404.html;
  location /_next/static/ {
    try_files $uri =404;
    add_header Cache-Control "public, max-age=31536000, immutable";
  }
  location / {
    try_files $uri $uri.html $uri/index.html =404;
  }
`);

/** Contents of SUPPORT_DIR. */
export const SUPPORT_FILES: Record<string, string> = {
  'assemble.sh': ASSEMBLE_SH,
  'spa.conf': SPA_CONF,
  'export.conf': EXPORT_CONF,
};
