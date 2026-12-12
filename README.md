# SocialBook

A reading community: book reviews and comments, a personal shelf, "readers like you" recommendations, public/private booklists, follows, in-app and opt-in e-mail notifications. Built for M7011E *Design of Dynamic Web Systems* as seven NestJS microservices with a React frontend, MongoDB, RabbitMQ and Keycloak, deployed to Kubernetes with Helm and Argo CD.

**Course report:** kept in a separate private repository (`Socialbook-Report`) shared with the team and the instructors. It covers architecture, CI/CD, security, monitoring, the database schema and the REQ1–27 checklist.

## Services

| Service | Responsibility | Code (own package.json, Dockerfile, tests) |
| --- | --- | --- |
| reviews | feed, shelf, recommendations, reviews, comments | `apps/backend/services/reviews` |
| users | signup, profiles, search, moderation | `apps/backend/services/users` |
| social | follows | `apps/backend/services/social` |
| booklists | booklists and items | `apps/backend/services/booklists` |
| notifications | inbox (RabbitMQ consumer) | `apps/backend/services/notifications` |
| recommendations | "readers like you" collaborative filtering | `apps/backend/services/recommendations` |
| email-worker | opt-in notification e-mails over SMTP | `apps/backend/services/email-worker` |
| frontend | React SPA + Nginx | `apps/frontend` |

## Run locally

Requires Docker with the Compose plugin and Node.js 20+.

```bash
docker compose up --build --wait --wait-timeout 240
node scripts/smoke-compose.mjs
```

Open <http://localhost:5173>, create an account and sign in with Keycloak. Locally every notification e-mail is caught by Mailpit at <http://localhost:8025> (admin console: <http://localhost:8081>, `local-admin` / `local-dev-keycloak`; local only).

Backend: build the shared library once (`cd apps/backend/libs/common && npm ci && npm run build`), then work on one service at a time (`cd apps/backend/services/reviews && npm ci && npm run build && npm test`). See [apps/backend/README.md](apps/backend/README.md). Frontend build: `cd apps/frontend && npm ci && npm run build`.

## Repository layout

```
apps/backend/services/<name>   one NestJS microservice each: own code, package.json,
                               Dockerfile, tests and CI job
apps/backend/libs/common       @socialbook/common: shared auth guards, bootstrap,
                               RabbitMQ client and event contracts
apps/frontend   React + Vite SPA, Nginx config, runtime Keycloak config
deploy/         Helm charts (backend, frontend, data, keycloak, ingress, prometheus,
                grafana, transport-security) and Argo CD applications
docs/           Detailed reference documentation
load-testing/   k6 load test
scripts/        Compose smoke test
```

## Documentation

- [Architecture](docs/architecture.md) · [Keycloak and authentication](docs/keycloak.md) · [API contracts](docs/api.md)
- [Database](docs/database.md) · [Performance](docs/performance.md) · [Deployment and certificates](docs/deployment.md) · [Hetzner evidence](docs/hetzner.md)
- [Security, privacy and ethics](docs/privacy.md) · [E-mail notifications](docs/email.md) · [Proposal](docs/proposal.md)
