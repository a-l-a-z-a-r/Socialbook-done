FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json ./
COPY vite.config.js ./
COPY index.html ./
COPY src ./src
COPY public ./public

RUN npm ci
RUN npm run build

FROM nginx:1.27-alpine

ENV REVIEWS_UPSTREAM=reviews:5000 \
    USERS_UPSTREAM=users:5000 \
    SOCIAL_UPSTREAM=social:5000 \
    NOTIFICATIONS_UPSTREAM=notifications:5000 \
    BOOKLISTS_UPSTREAM=booklists:5000 \
    RECOMMENDATIONS_UPSTREAM=recommendations:5000 \
    EMAIL_WORKER_UPSTREAM=email-worker:5000 \
    IMPORT_WORKER_UPSTREAM=import-worker:5000 \
    FEED_FANOUT_UPSTREAM=feed-fanout:5000 \
    MODERATION_WORKER_UPSTREAM=moderation-worker:5000 \
    SEARCH_INDEXER_UPSTREAM=search-indexer:5000 \
    COVER_THUMBNAILER_UPSTREAM=cover-thumbnailer:5000

COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder /app/dist /usr/share/nginx/html
