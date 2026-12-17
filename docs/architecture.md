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

1. Reviews writes the comment and its pending-notification marker in one MongoDB document, so the write succeeds even when the broker is down.
2. The relay reads up to 50 pending comments per second (partial index) and publishes each with the comment ID as message ID. After RabbitMQ confirms, it clears the marker. A comment whose event fails schema validation is marked `notificationFailed` and skipped, so it cannot block later comments.
3. Notifications validates the payload and message ID, upserts by event ID under a unique index, then acknowledges. Replays produce one notification. A write failure is retried once; a second failure (or an invalid message) goes to the dead-letter queue.
4. The Notifications page polls every ten seconds while visible.
5. The e-mail worker has **its own queue** bound to the same two routing keys, so a slow or broken SMTP server never delays in-app notifications. Per event it checks the delivery receipt (already sent?), the reader's opt-in, looks up the address in Keycloak, sends, then records the receipt keyed by message ID. Messages older than 24 h expire. See [e-mail notifications](https://github.com/a-l-a-z-a-r/Socialbook-Explained/blob/main/docs/email.md).
6. The recommendations service consumes `review.created` into its own `ratings` collection (one row per reader and book, newer rating wins), so it never reads the reviews database. On an empty database it backfills once from the reviews service's internal `GET /api/internal/ratings`.

7. Six more workers each consume their own queue: import-worker, feed-fanout, moderation-worker, search-indexer, cover-thumbnailer and digest-scheduler. Their queue settings, metrics and alerts are in [messaging, metrics and dashboards](https://github.com/a-l-a-z-a-r/Socialbook-Explained/blob/main/docs/messaging.md). Every consumer uses the same rules from `@socialbook/common/queue`: ack only after the handler finishes, retry once, then the dead-letter queue.

This is at-least-once delivery with idempotent consumers. Booklist notifications are best-effort (bounded follower lookup).

## Read performance

The feed uses a descending ObjectId cursor, a projection and a hard limit, so deep pages avoid offset scans. Reading activity uses the reader + timestamp index. `GET /api/recommendations` (reviews) blends the reader's genre averages with a small starter catalogue. `GET /api/suggestions` (recommendations service) does user-based collaborative filtering: it loads only readers who share at least one rated book (`{book: 1}` index, at most 500 candidates and 20 000 rows), scores agreement and returns books the closest readers loved; readers with no overlap get popular books instead. See [measurements](https://github.com/a-l-a-z-a-r/Socialbook-Explained/blob/main/docs/performance.md) and [how the filter works](#collaborative-filtering).

## Collaborative filtering

Implemented in `src/recommendations/collaborative-filter.ts`, short enough to read top to bottom:

1. **Agreement** between two readers over the books both rated: `1 - average |star difference| / 4`. Same stars = 1, 1 vs 5 = 0.
2. **Confidence**: one shared book is weak evidence, so agreement is multiplied by `shared / (shared + 2)`.
3. **Neighbours**: readers with agreement ≥ 0.5, the 25 highest weights.
4. **Prediction** for each book a neighbour rated and you did not: the weight-averaged stars. Books predicted below 3.5 are dropped; the rest are sorted by prediction, then by number of supporting readers.

The response says which strategy ran (`collaborative` or `popular`) and how many similar readers it used, and each suggestion carries a plain-language reason.

## Known limits and next steps

- `apps/frontend/src/App.jsx` holds routing and state; pages live in `views/`, shared UI in `components/`, and the API client, session handling and formatting in `lib/`. The browser has no Keycloak dependency: sign-in goes through the users service (see [Keycloak](https://github.com/a-l-a-z-a-r/Socialbook-Explained/blob/main/docs/keycloak.md#login-and-token-refresh)).
- Routing is duplicated between the Ingress and the Nginx template (see above).
- Suggestions are computed per request (typically a few milliseconds at course scale, see the `recommendations_compute_seconds` metric). At much larger scale they would be precomputed per reader.
- Single MongoDB and RabbitMQ instances are availability limits.
- `/api/internal/*` relies on a shared key and on not being routed publicly. A NetworkPolicy or the optional mesh (`deploy/transport-security`) would add network-level isolation.
- Deleting a Keycloak account leaves the user's content in MongoDB (see [privacy](https://github.com/a-l-a-z-a-r/Socialbook-Explained/blob/main/docs/privacy.md)).
