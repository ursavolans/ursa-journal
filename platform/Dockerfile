# Ursa Journal (platform): TanStack Start on Bun. See docs/tech-spec.md §9.2.
# Build from the repository root:
#   docker build -f platform/Dockerfile -t ursa-journal:<version> .
# Secrets (DATABASE_URL, JOURNAL_PASSWORD) only as runtime environment, never in the image.
# The Bun version repeats .bun-version (test/image.test.ts compares them).
ARG BUN_VERSION=1.4.5
FROM oven/bun:${BUN_VERSION}-alpine AS build
WORKDIR /app/platform
COPY platform/package.json platform/bun.lock ./
RUN bun install --frozen-lockfile
COPY platform/tsconfig.json platform/vite.config.ts ./
COPY platform/public ./public
COPY platform/src ./src
# The look is shared with the legacy diary (src/styles/live.css).
COPY journal*.css frost-sky.webp ../
COPY fonts ../fonts
COPY studies/cloud/atmosphere.css studies/cloud/tokens.css studies/cloud/*.svg studies/cloud/morning.webp ../studies/cloud/
COPY studies/cloud/fonts ../studies/cloud/fonts
RUN bun run build

ARG BUN_VERSION=1.4.5
FROM oven/bun:${BUN_VERSION}-alpine
WORKDIR /app
COPY platform/package.json platform/bun.lock ./
RUN bun install --frozen-lockfile --production
COPY --from=build /app/platform/dist ./dist
# prod/ holds the start, migration, backup and restore commands; they use src/server and src/db.
COPY platform/prod ./prod
COPY platform/drizzle ./drizzle
COPY platform/src/db ./src/db
COPY platform/src/server ./src/server
ENV NODE_ENV=production PORT=4400 HOST=0.0.0.0 DATA_DIR=/data/files BACKUP_DIR=/data/backups TRUST_PROXY=1
ARG BUILD_ID=docker
ENV BUILD_ID=${BUILD_ID}
RUN mkdir -p /data/files /data/backups && chown -R bun:bun /data
USER bun
EXPOSE 4400
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:4400/healthz || exit 1
CMD ["sh", "-c", "bun prod/migrate.ts && exec bun prod/server.ts"]
