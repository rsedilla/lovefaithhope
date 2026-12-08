# API image (SKILL.md §2.1, §2.7). Built only by CI (GitHub Actions), tagged with the full
# commit SHA and pushed to ghcr.io/<owner>/lfh-api; servers only pull it (§2.14).
# CI runs, from the repo root:
#   docker build -f infra/api.Dockerfile -t ghcr.io/<owner>/lfh-api:<full-sha> .
FROM node:22.23.5-alpine3.25 AS build
WORKDIR /app
COPY apps/api/package.json apps/api/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY apps/api/ ./
RUN npm run build && npm prune --omit=dev

FROM node:22.23.5-alpine3.25
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=root:root /app/package.json ./
COPY --from=build --chown=root:root /app/node_modules ./node_modules
COPY --from=build --chown=root:root /app/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/main.js"]
