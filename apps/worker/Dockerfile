# Build from the repository root: docker build -f apps/worker/Dockerfile .
# The full image already has git, and app builds use it too, so it takes no extra space.
FROM node:22-bookworm
RUN npm install --global pnpm@11.0.8
COPY --from=docker:28-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:28-cli /usr/local/libexec/docker/cli-plugins/docker-buildx /usr/local/libexec/docker/cli-plugins/docker-buildx

WORKDIR /levi
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/github/package.json packages/github/
COPY packages/telemetry/package.json packages/telemetry/
COPY apps/worker/package.json apps/worker/
RUN --mount=type=cache,id=levi-pnpm,target=/pnpm-store pnpm install --store-dir /pnpm-store --frozen-lockfile --prod --filter @levi/worker...
COPY packages/core packages/core
COPY packages/db packages/db
COPY packages/github packages/github
COPY packages/telemetry packages/telemetry
COPY apps/worker apps/worker

# Runs the TypeScript directly; Node removes the types.
ENV NODE_ENV=production NODE_NO_WARNINGS=1
# Measured: 10 to 25% less memory, and as fast as before.
ENV MALLOC_ARENA_MAX=2 NODE_OPTIONS=--max-semi-space-size=2
LABEL levi.part=platform
CMD ["node", "apps/worker/src/main.ts"]
