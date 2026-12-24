# Build from the repository root:
#   docker build -f apps/api/Dockerfile .                    API and worker
#   docker build -f apps/api/Dockerfile --target migrate .   one-shot migrations
FROM node:26-alpine AS base
# Prisma's migration engine needs OpenSSL.
RUN apk add --no-cache openssl && corepack enable
ENV CI=true
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
# The git hook setup needs husky, which a filtered install leaves out.
RUN npm pkg delete scripts.prepare

# --- Runtime dependencies only ---
FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --prod --filter @docusense/api

# --- Build ---
FROM base AS build
RUN pnpm install --frozen-lockfile --filter @docusense/api
COPY apps/api apps/api
# Generates the Prisma client (which also downloads the migration engine), then compiles.
RUN pnpm --filter @docusense/api build

# --- Migrations: the Prisma CLI is a dev dependency, so it stays out of the runtime image ---
FROM build AS migrate
ENV NODE_ENV=production
WORKDIR /repo/apps/api
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# --- Runtime ---
FROM node:26-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /repo/apps/api
COPY --from=prod-deps /repo/node_modules /repo/node_modules
COPY --from=prod-deps /repo/apps/api/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
COPY apps/api/package.json ./

USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD wget -qO /dev/null "http://127.0.0.1:${PORT:-4000}/api/health" || exit 1

CMD ["node", "dist/index.js"]
