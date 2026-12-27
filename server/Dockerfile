# Ursa Journal server. Build from the Ursa_Journal folder so the UI files are included:
#   docker build -f server/Dockerfile -t ursa-journal:<version> .
# Secrets (DATABASE_URL, JOURNAL_PASSWORD) only as runtime environment, never in the image.
ARG BUN_VERSION=1.4.5
FROM oven/bun:${BUN_VERSION}-alpine
WORKDIR /app/server
COPY server/package.json server/bun.lock ./
RUN bun install --frozen-lockfile --production
COPY server/src ./src
COPY server/scripts ./scripts
COPY server/drizzle ./drizzle
COPY server/public ./public
# UI: journal.html and its assets only (the server folder stays out).
COPY journal.html journal*.css journal*.js *.jpg *.webp ../
COPY fonts ../fonts
COPY studies/cloud/atmosphere.css studies/cloud/tokens.css studies/cloud/*.svg studies/cloud/morning.webp ../studies/cloud/
COPY studies/cloud/fonts ../studies/cloud/fonts
ENV NODE_ENV=production PORT=4400 HOST=0.0.0.0 UI_DIR=.. DATA_DIR=/data/files BACKUP_DIR=/data/backups TRUST_PROXY=1
ARG BUILD_ID=docker
ENV BUILD_ID=${BUILD_ID}
RUN mkdir -p /data/files /data/backups && chown -R bun:bun /data
USER bun
EXPOSE 4400
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:4400/healthz || exit 1
CMD ["sh", "-c", "bun scripts/migrate.ts && exec bun src/main.ts"]
