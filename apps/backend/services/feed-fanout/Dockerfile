# Builds ONLY the feed-fanout service. Build context: apps/backend
#   docker build -f services/feed-fanout/Dockerfile -t socialbook-feed-fanout apps/backend
# The image holds this service's compiled code, its own dependencies and the
# shared @socialbook/common library: no code from any other service.

# 1. Build the shared library (a versioned internal package).
FROM node:20-alpine AS common
WORKDIR /build/libs/common
COPY libs/common/package*.json ./
RUN npm ci
COPY libs/common/tsconfig*.json ./
COPY libs/common/src ./src
COPY libs/common/schemas ./schemas
RUN npm run build

# 2. Install and build this service against it.
FROM node:20-alpine AS build
WORKDIR /build/libs/common
COPY --from=common /build/libs/common/package.json ./
COPY --from=common /build/libs/common/dist ./dist
COPY --from=common /build/libs/common/schemas ./schemas
WORKDIR /build/services/feed-fanout
COPY services/feed-fanout/package*.json services/feed-fanout/.npmrc ./
RUN npm ci
COPY services/feed-fanout/tsconfig*.json ./
COPY services/feed-fanout/src ./src
RUN npm run build && npm prune --omit=dev

# 3. Runtime: only what this service needs.
FROM node:20-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /build/services/feed-fanout/package.json ./
COPY --from=build /build/services/feed-fanout/node_modules ./node_modules
COPY --from=build /build/services/feed-fanout/dist ./dist
USER node
EXPOSE 5000
CMD ["node", "dist/main.js"]
