# SocialBook architecture

SocialBook is a reading community: reviews and comments, shelves and recommendations, booklists, follows and notifications. This page is the map of the system. Details live in [API contracts](https://github.com/a-l-a-z-a-r/Socialbook-Explained/blob/main/docs/api.md), [Keycloak and authentication](https://github.com/a-l-a-z-a-r/Socialbook-Explained/blob/main/docs/keycloak.md), [database ownership](https://github.com/a-l-a-z-a-r/Socialbook-Explained/blob/main/docs/database.md) and [deployment](https://github.com/a-l-a-z-a-r/Socialbook-Explained/blob/main/docs/deployment.md).

Three interactive pages open in a browser: [request flows](architecture/request-flows.html) (what happens on the cluster when a user clicks something), [the backend split](architecture/split-microservices.html) (one project and image per service, and the flow of a change from push to rollout) and [the messaging services](architecture/messaging-services.html) (how one event travels through six queues, and what Prometheus and Grafana show about it).

## At a glance

| Concern | Choice |
| --- | --- |
| Frontend | React 18 + Vite single-page app, served by Nginx (`apps/frontend`) |
| Backend | **Thirteen NestJS 10 microservices** (seven product APIs, six event-driven workers) (`apps/backend/services/*`), each with its own code, dependencies, Dockerfile, image and CI job, plus a small shared library (`apps/backend/libs/common`) |
| Identity | Keycloak (OIDC, Authorization Code + PKCE), PostgreSQL-backed in Kubernetes |
| Data | MongoDB, one logical database per service |
| Messaging | RabbitMQ topic exchange `socialbook.events`, outbox relay, one queue per consumer, idempotent consumers, retry once then dead-letter queue (see [messaging](https://github.com/a-l-a-z-a-r/Socialbook-Explained/blob/main/docs/messaging.md)) |
| Delivery | Docker images per service, Helm charts, Argo CD (GitOps), Traefik ingress, cert-manager |
| Observability | Prometheus scrapes `/metrics` on every service and RabbitMQ's per-queue metrics; Grafana dashboards *Socialbook Overview* and *Socialbook Messaging*; queue alerts |

## Services

Each service is a separate project under `apps/backend/services/<name>` and builds into its own image that contains only that service. They share no code by import: what all of them need (`/api` prefix, validation, Mongo-operator sanitising, CORS, Prometheus metrics, Swagger, the Keycloak guards, the RabbitMQ client and event contracts) lives in the internal library `@socialbook/common`, which each service installs as a dependency. All listen on port 5000.

| Service | Code | Owns | Mongo DB | Publishes | Calls |
| --- | --- | --- | --- | --- | --- |
| **reviews** | `services/reviews` | feed, shelf, recommendations, reviews, books, comments, import requests | `reviews` | `review.created`, `review.commented` (outbox), `import.requested` | — |
| **users** | `services/users` | signup, profiles, user search, moderation | `users` (profiles) | — | Keycloak Admin API (service account) |
| **social** | `services/social` | follows | `social` | — | booklists (internal) |
| **booklists** | `services/booklists` | booklists and items, visibility | `booklists` | `booklist.updated` | social (internal) |
| **notifications** | `services/notifications` | inbox | `notifications` | — | consumes `review.commented`, `booklist.updated` |
| **recommendations** | `services/recommendations` | "readers like you" suggestions (collaborative filtering) | `recommendations` (ratings copy) | — | consumes `review.created`; reviews (internal, one-time backfill) |
| **email-worker** | `services/email-worker` | opt-in notification e-mails, weekly digest e-mails, e-mail preferences | `email` (preferences, delivery receipts) | — | consumes `review.commented`, `booklist.updated`, `digest.weekly`; Keycloak Admin API (address lookup); SMTP (Gmail) |
| **import-worker** | `services/import-worker` | book catalogue imported from Open Library | `imports` (jobs, catalogue) | — | consumes `import.requested`; Open Library |
| **feed-fanout** | `services/feed-fanout` | per-reader timelines (`/api/timeline`) | `timeline` | — | consumes `review.created`, `booklist.updated`, `review.flagged`; social (internal: followers) |
| **moderation-worker** | `services/moderation-worker` | rule-based flags (`/api/moderation/flags`) | `moderation` | `review.flagged` | consumes `review.created`, `review.commented` |
| **search-indexer** | `services/search-indexer` | full-text search (`/api/search`) | `search` | — | consumes `review.created`, `review.flagged` |
| **cover-thumbnailer** | `services/cover-thumbnailer` | WebP thumbnails (`/api/covers`) | `covers` | — | consumes `review.created`; cover hosts (allow-list) |
| **digest-scheduler** | `services/digest-scheduler` | weekly review tallies, digest schedule | `digest` | `digest.weekly` | consumes `review.created` |

### Code layout (`apps/backend`)

```
services/<name>/          one microservice = one independent project
  package.json            only the dependencies this service uses
  Dockerfile              builds an image with this service only
  src/main.ts             starts the service
  src/<name>.module.ts    composes its controllers and providers
  src/<domain>/           Mongoose schemas + services it owns (e.g. reviews/, comments/)
  test/                   its own Jest tests (unit + HTTP)
libs/common/              @socialbook/common, the shared internal library
  src/auth/               Keycloak JWT guard, internal-API guard, admin client
  src/bootstrap/          /api prefix, validation, sanitising, CORS, metrics, Swagger
  src/queue/              RabbitMQ client (separate entry point: @socialbook/common/queue)
  src/schema/ schemas/    JSON-schema validator and the event contracts
  src/testing/            test harness (fake Keycloak, app runner)
```

| Service | Its own code | Extra dependencies |
| --- | --- | --- |
| reviews | reviews/, comments/, app.service, seed and benchmark scripts | amqplib |
| users | auth/ (login, roles), profiles/ | none |
| social | friends/, booklists HTTP client | none |
| booklists | booklists/, followers HTTP client | amqplib |
| notifications | notifications/, API schema for internal producers | amqplib |
| recommendations | recommendations/ (ratings copy, collaborative filter), metrics | amqplib |
| email-worker | email/ (mailer, templates, preferences, worker), metrics | amqplib, nodemailer |

A service never imports another service's code and never opens another service's database: it uses an HTTP call or an event. Changing one service rebuilds and redeploys only that service. A change to `libs/common` is a change to every service's dependency, so CI rebuilds them all.

### Build and release

- **CI** (`.github/workflows/ci.yml`): builds and tests the library, then runs one job per *changed* service (install, build, test). Frontend, Helm lint and a Compose smoke test run alongside.
- **Images** (`.github/workflows/docker-publish.yml`): each values file records the commit its image was built from. Only services whose folder (or the library) changed since then are rebuilt, tagged with the commit SHA, and pushed; only their tags are updated, so Argo CD rolls out only those Deployments.

## C4 system context

```mermaid
flowchart LR
  Reader[Reader] --> App[SocialBook]
  Moderator[Moderator] --> App
  App --> IdP[Keycloak identity provider]
  Team[Course team] --> Git[GitHub]
  Git --> Cluster[Kubernetes and Argo CD]
  Cluster --> App
```

## C4 containers

```mermaid
flowchart LR
  B[Browser] -->|HTTPS| I[Ingress]
  B -->|OIDC + PKCE| K[Keycloak]
  K --> P[(PostgreSQL)]
  I --> F[React and Nginx]
  I --> R[Reviews API]
  I --> U[Users API]
  I --> S[Social API]
  I --> L[Booklists API]
  I --> N[Notifications API]
  I --> RC[Recommendations API]
  I --> EW[E-mail worker]
  U -->|Service account| K
  R & U & S & L & N -.->|JWKS| K
  S -->|Internal key: public lists| L
  L -->|Internal key: followers| S
  R -->|Outbox relay, confirmed publish| Q[RabbitMQ]
  L -->|Booklist events| Q
  Q --> N
  Q -->|review.created| RC
  Q -->|review.commented, booklist.updated| EW
  RC -->|Internal key: ratings backfill| R
  EW -->|Service account: e-mail lookup| K
  EW -->|SMTP over TLS| SMTP[Gmail SMTP]
  Q --> W[Six messaging workers: import, fan-out, moderation, search, covers, digest]
  W -->|review.flagged, digest.weekly| Q
  RC --> RD[(Ratings copy)]
  EW --> ED[(Preferences and receipts)]
  R --> A[(Reviews and comments)]
  U --> D[(Profiles)]
  S --> E[(Follows)]
  L --> H[(Booklists and items)]
  N --> J[(Notifications)]
  M[Prometheus] -->|Scrape API Pods| R & U & S & L & N & RC & EW & W
  M -->|Per-queue metrics| Q
  G[Grafana] --> M
```

The course deployment runs one MongoDB server with a logical database per service; each service only uses its own models, so moving a database to its own instance is a connection-string change. Identity records live in Keycloak's PostgreSQL. Cross-service references are IDs plus application-level access checks.

## Request path

```mermaid
sequenceDiagram
  participant B as Browser
  participant G as Ingress (k8s) / Nginx (compose)
  participant A as API service
  participant K as Keycloak
  B->>G: GET /api/feed  (Authorization: Bearer access token)
  G->>A: route by path prefix (/api/feed -> reviews)
  A->>K: fetch realm JWKS (cached, backchannel URL)
  A->>A: verify signature, iss, aud, typ=Bearer
  A-->>B: 200 JSON
```

Path-prefix routing is defined twice and must be kept in step: `deploy/ingress/templates/ingress.yaml` (Kubernetes) and `apps/frontend/nginx/default.conf.template` (compose and the frontend container).

## Trust boundaries

| Caller → callee | Credential | Check |
| --- | --- | --- |
| Browser → any API | Keycloak access token | `KeycloakAuthGuard`: signature (JWKS), issuer, audience `socialbook`, `typ: Bearer` |
| Moderator → users admin routes | same token + realm role `admin` | `RolesGuard` |
| users → Keycloak Admin API | `socialbook-admin` client credentials | Keycloak realm-management roles (manage/view/query users) |
| social ↔ booklists, producers → notifications | `Authorization: Bearer $INTERNAL_API_KEY` | `InternalApiGuard` (constant-time compare). `/api/internal/*` is not routed by the ingress or Nginx. |
| Services → RabbitMQ / MongoDB | credentials from the `socialbook-data` Secret | broker / database auth |

## Events and delivery guarantees

```mermaid
flowchart LR
  C[Comment write] -->|same document: notificationPending| DB[(reviews DB)]
  DB --> Relay[Outbox relay, 1 s, batch 50]
  Relay -->|confirm channel, messageId = commentId| X{{socialbook.events}}
  BL[Booklists] -->|booklist.updated| X
  X -->|review.commented, booklist.updated| Q[socialbook.notification-delivery]
  Q --> Cons[Notifications consumer]
  Cons -->|upsert by sourceEventId| NDB[(notifications DB)]
  Q -.->|invalid, or failed twice| DLQ[socialbook.notification-dead-letter]
  X -->|review.commented, booklist.updated| EQ[socialbook.email-delivery, TTL 24 h]
  EQ --> EW[E-mail worker]
  X -->|review.created| RQ[socialbook.recommendations]
  RQ --> RC[Recommendations rating consumer]
  X -->|import.requested| IQ[socialbook.import-jobs]
  IQ --> IW[import-worker]
  X -->|review.created, review.commented| MQ[socialbook.moderation]
  MQ --> MW[moderation-worker]
  MW -->|review.flagged| X
  X -->|review.created, booklist.updated, review.flagged| FQ[socialbook.feed-fanout]
  X -->|review.created, review.flagged| SQ[socialbook.search-index]
  X -->|review.created| CQ[socialbook.cover-thumbnails]
  X -->|review.created| DQ[socialbook.digest-tally]
  DQ --> DS[digest-scheduler]
  DS -->|digest.weekly, Mondays| X
  X -->|digest.weekly| EQ
```

