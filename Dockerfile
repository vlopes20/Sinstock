# syntax=docker/dockerfile:1
# Same Node/npm line as .nvmrc and packageManager. Build on linux/amd64.
FROM node:24.21.0-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV TZ=America/Sao_Paulo NODE_USE_SYSTEM_CA=1

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN npm ci --prefix frontend
COPY nest-cli.json tsconfig.json tsconfig.build.json prisma.config.ts ./
COPY backend/src ./backend/src
COPY backend/prisma ./backend/prisma
COPY frontend ./frontend
# Non-secret, nonexistent build-only database; no connection is made.
RUN DATABASE_URL=mysql://build:build@localhost:3306/build npm run build:release

FROM base AS production-dependencies
COPY package.json package-lock.json ./
# Prisma/TypeScript are optional peers of the client. Omit both dev and optional
# packages in this target; the generated client is copied from the full build.
# bcrypt prebuilds are bundled in its required package, not optional packages.
RUN npm ci --omit=dev --omit=optional --ignore-scripts && npm cache clean --force

# CLI Prisma and bootstrap are isolated from the runtime image.
FROM base AS admin
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json /app/package-lock.json /app/prisma.config.ts ./
COPY --from=build /app/backend/prisma ./backend/prisma
COPY --from=build /app/backend/src/common/mysql-settings.cjs ./backend/src/common/
COPY backend/scripts/project-paths.cjs backend/scripts/mysql-config.cjs backend/scripts/bootstrap-policy.cjs backend/scripts/bootstrap-admin.cjs backend/scripts/northflank-bootstrap.cjs ./backend/scripts/
COPY deploy/northflank/ingress-probe.cjs ./deploy/northflank/
ENV NODE_ENV=production
USER node
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

# Last target is the default web image. No compiler, migration CLI or DB clients.
FROM base AS runtime
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/package.json /app/prisma.config.ts ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/frontend/index.html ./frontend/index.html
COPY --from=build /app/frontend/assets ./frontend/assets
COPY --from=build /app/frontend/js ./frontend/js
COPY --from=build /app/frontend/pages ./frontend/pages
ENV NODE_ENV=production
USER node
# Fail at image build if native bcrypt or the generated Prisma client cannot load.
RUN node -e "require('bcrypt').hashSync('image-build-probe', 4); require('@prisma/client'); require('./dist/common/mysql-settings.cjs')"
EXPOSE 3000
STOPSIGNAL SIGTERM
CMD ["node", "dist/main.js"]
