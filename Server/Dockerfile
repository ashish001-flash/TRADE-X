FROM node:22-alpine AS base

WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY db/package.json ./db/
COPY client/package.json ./client/

RUN npm ci --omit=dev --workspace=server --include-workspace-root=false

COPY server/shared ./server/shared
COPY server/api ./server/api
COPY server/gateway ./server/gateway
COPY server/simulator ./server/simulator
COPY server/engine ./server/engine

WORKDIR /app/server
ENV NODE_ENV=production

CMD ["node", "api/index.js"]
