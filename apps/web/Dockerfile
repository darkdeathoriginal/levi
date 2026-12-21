# Build from the repository root: docker build -f apps/web/Dockerfile .
FROM node:22-bookworm AS build
RUN npm install --global pnpm@11.0.8
WORKDIR /levi
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/auth/package.json packages/auth/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/github/package.json packages/github/
COPY packages/telemetry/package.json packages/telemetry/
COPY apps/cli/package.json apps/cli/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,id=levi-pnpm,target=/pnpm-store pnpm install --store-dir /pnpm-store --frozen-lockfile --filter @levi/web...
COPY tsconfig.json ./
COPY packages packages
COPY apps/cli apps/cli
COPY apps/web apps/web
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @levi/web build

FROM node:22-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
# Measured: 10 to 25% less memory, and as fast as before.
ENV MALLOC_ARENA_MAX=2 NODE_OPTIONS=--max-semi-space-size=2
LABEL levi.part=platform
WORKDIR /levi
COPY --from=build --chown=node:node /levi/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /levi/apps/web/.next/static apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
