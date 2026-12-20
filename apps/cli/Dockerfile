# The "levi" command on a server. Build from the repository root: docker build -f apps/cli/Dockerfile .
FROM node:22-bookworm-slim
RUN npm install --global pnpm@11.0.8
WORKDIR /levi
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/auth/package.json packages/auth/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY apps/cli/package.json apps/cli/
RUN --mount=type=cache,id=levi-pnpm,target=/pnpm-store pnpm install --store-dir /pnpm-store --frozen-lockfile --prod --filter @levi/cli...
COPY packages/auth packages/auth
COPY packages/core packages/core
COPY packages/db packages/db
COPY apps/cli apps/cli
ENV NODE_ENV=production NODE_NO_WARNINGS=1
LABEL levi.part=platform
USER node
ENTRYPOINT ["node", "apps/cli/src/main.ts"]
