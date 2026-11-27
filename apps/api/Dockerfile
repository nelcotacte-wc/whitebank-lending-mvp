# API image. Build from the repository root (Compose does this):
#   docker build -f apps/api/Dockerfile .
# The same image runs the API (node dist/main.js) and the one-shot
# prepare-database job (node dist/cli/prepare-database.js).

FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
ENV TURBO_TELEMETRY_DISABLED=1
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

# Stage 1: keep only the files the API and its workspace dependencies need.
# No node_modules yet, so run the turbo CLI through pnpm dlx (pnpm version from packageManager).
# Keep TURBO_VERSION equal to the lockfile's.
FROM base AS pruner
ARG TURBO_VERSION=2.11.13
COPY . .
RUN pnpm dlx turbo@${TURBO_VERSION} prune @whitebank-lending-mvp/api --docker

# Stage 2: install from the pruned lockfile, then build.
FROM base AS builder
COPY --from=pruner /repo/out/json/ .
COPY --from=pruner /repo/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ .
# turbo prune leaves out the shared TypeScript configs that every package extends.
COPY tsconfig.base.json tsconfig.node.json tsconfig.react.json ./
RUN pnpm exec turbo build --filter=@whitebank-lending-mvp/api
# A self-contained, production-only copy of the API with its built workspace packages.
RUN pnpm --filter @whitebank-lending-mvp/api deploy --prod /deploy

# Stage 3: slim runtime, non-root, no NODE_ENV baked in (Compose or the host sets it).
FROM node:22-alpine AS runtime
WORKDIR /app
COPY --from=builder --chown=node:node /deploy/node_modules ./node_modules
COPY --from=builder --chown=node:node /repo/apps/api/dist ./dist
COPY --from=builder --chown=node:node /deploy/package.json ./package.json
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
