# Build from the repository root:
#   docker build -f apps/web/Dockerfile --build-arg NEXT_PUBLIC_API_URL=... \
#     --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=... .
FROM node:24-alpine AS build
RUN corepack enable
ENV CI=true NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
# The git hook setup needs husky, which a filtered install leaves out.
RUN npm pkg delete scripts.prepare
RUN pnpm install --frozen-lockfile --filter web
COPY apps/web apps/web

# These end up inside the browser bundle, so they are fixed at build time.
# Both are public values. Never pass a secret as a build argument.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ARG STORAGE_ORIGIN
RUN test -n "$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY" \
  || { echo "Set the NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY build argument" >&2; exit 1; }
RUN BUILD_STANDALONE=1 pnpm --filter web build

# --- Runtime ---
FROM node:24-alpine AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO /dev/null "http://127.0.0.1:${PORT}/favicon.ico" || exit 1

CMD ["node", "apps/web/server.js"]
