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
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --prod --filter @levi/worker...
COPY packages packages
COPY apps/worker apps/worker

# Runs the TypeScript directly; Node removes the types.
ENV NODE_ENV=production NODE_NO_WARNINGS=1
CMD ["node", "apps/worker/src/main.ts"]
