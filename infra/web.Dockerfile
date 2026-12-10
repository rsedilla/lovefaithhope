# Web image (SKILL.md §2.7): the Next.js static export served by a small Caddy image.
# One image, promoted from staging to production (ADR 0003, ADR 0020), holds BOTH builds:
#   /srv/staging  the staging build (sample layouts, accounts on)                = apps/web/out
#   /srv/prod     the production build (no samples; accounts off, SKILL.md §3.1) = apps/web/out-production
# Approval flags show in both builds until the text is approved (ADR 0029 Decision 3, SKILL.md §14.1).
# The web container's LFH_ENV (compose.yaml) picks the folder (web/Caddyfile); the names match LFH_ENV's values.
# Built only by CI (GitHub Actions), tagged with the full commit SHA and pushed to
# ghcr.io/<owner>/lfh-web; servers only pull it (§2.14). CI runs, from the repo root:
#   docker build -f infra/web.Dockerfile -t ghcr.io/<owner>/lfh-web:<full-sha> .
# web.Dockerfile.dockerignore keeps everything else in the repo out of the build.
FROM node:22.23.5-alpine3.25 AS build
WORKDIR /app
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY apps/web/ ./
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build:all

FROM caddy:2.11.9-alpine
COPY infra/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/out /srv/staging
COPY --from=build /app/out-production /srv/prod
USER 65534:65534
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
