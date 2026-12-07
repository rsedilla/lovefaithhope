# Web image (SKILL.md §2.7): the Next.js static export served by a small Caddy image.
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
RUN npm run build

FROM caddy:2.11.9-alpine
COPY infra/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/out /srv
USER 65534:65534
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
