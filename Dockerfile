# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# 1) Compilation du client React/Vite
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
COPY shared/ /app/shared/
RUN npm run build

# ---------------------------------------------------------------------------
# 2) Dépendances de production du serveur (better-sqlite3 compilé si besoin)
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS server-deps
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci --omit=dev

# ---------------------------------------------------------------------------
# 3) Image d'exécution
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=4500 \
    DATA_DIR=/data

COPY package*.json ./
COPY --from=server-deps /app/node_modules ./node_modules
COPY server ./server
COPY shared ./shared
COPY --from=client-build /app/client/dist ./server/public

RUN mkdir -p /data && chown -R node:node /data /app
USER node

EXPOSE 4500
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=4s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4500) + '/api/meta').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/index.js"]
