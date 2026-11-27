# admin console image. Build from the repository root (Compose does this):
#   docker build -f apps/admin/Dockerfile .
# Next.js standalone output; the console needs only API_INTERNAL_URL and COOKIE_SECURE at run time.

FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
ENV TURBO_TELEMETRY_DISABLED=1
ENV NEXT_TELEMETRY_DISABLED=1
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

# Stage 1: keep only the files this console and its workspace dependencies need.
# No node_modules yet, so run the turbo CLI through pnpm dlx (pnpm version from packageManager).
# Keep TURBO_VERSION equal to the lockfile's.
FROM base AS pruner
ARG TURBO_VERSION=2.11.13
COPY . .
RUN pnpm dlx turbo@${TURBO_VERSION} prune @whitebank-lending-mvp/admin --docker

# Stage 2: install from the pruned lockfile, then build.
FROM base AS builder
COPY --from=pruner /repo/out/json/ .
COPY --from=pruner /repo/out/pnpm-lock.yaml ./pnpm-lock.yaml
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ .
# turbo prune leaves out the shared TypeScript configs that every package extends.
COPY tsconfig.base.json tsconfig.node.json tsconfig.react.json ./
RUN pnpm exec turbo build --filter=@whitebank-lending-mvp/admin
# The console has no public folder yet; keep the copy below working either way.
RUN mkdir -p apps/admin/public

# Stage 3: slim runtime, non-root, no NODE_ENV baked in.
FROM node:22-alpine AS runtime
WORKDIR /app
COPY --from=builder --chown=node:node /repo/apps/admin/.next/standalone ./
COPY --from=builder --chown=node:node /repo/apps/admin/.next/static ./apps/admin/.next/static
COPY --from=builder --chown=node:node /repo/apps/admin/public ./apps/admin/public
USER node
ENV HOSTNAME=0.0.0.0
ENV PORT=3002
EXPOSE 3002
CMD ["node", "apps/admin/server.js"]
