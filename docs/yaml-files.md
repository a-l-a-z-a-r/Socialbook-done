# YAML files

Every YAML file in the repository, grouped by what it does. There are 116 of them: 2 GitHub workflows, 1 Compose file, 6 Argo CD files, 104 Helm chart files and 3 local monitoring configs.

How they fit together:

```
push to main
  └─ .github/workflows/ci.yml            tests what changed
       └─ .github/workflows/docker-publish.yml   builds images, writes new tags into deploy/*/values.yaml
            └─ Argo CD (deploy/argocd/hetzner)    sees the new tag in Git
                 └─ Helm charts (deploy/*)        rendered and applied to the cluster
```

Locally, `compose.yaml` runs the same images without Kubernetes, and `deploy/local/*` gives it the same Prometheus and Grafana setup.

## CI/CD: `.github/workflows/`

| File | What it does |
| --- | --- |
| `.github/workflows/ci.yml` | Runs on every push. Job `changes` finds which components changed. `common-lib` builds and tests the shared library. `service` installs, builds and tests each changed service with a 50 % coverage minimum. `build-frontend` builds the React app. `validate-helm` lints and renders every chart. `smoke-compose` starts the whole Compose stack and runs `scripts/smoke-compose.mjs`. |
| `.github/workflows/docker-publish.yml` | Starts after a successful CI run on a push to `main`. `plan` picks the components whose folder (or the shared library) changed since the commit recorded in their values file. `image` builds and pushes `alazar111/socialbook-<name>:<commit SHA>`. `deploy-tags` writes the new tags into the values files in a `[skip ci]` commit, which is what Argo CD deploys. |

## Local stack: `compose.yaml`

| File | What it does |
| --- | --- |
| `compose.yaml` | Runs the whole system on one machine: MongoDB, RabbitMQ, Keycloak, the 13 backend services, the frontend (Nginx, which forwards `/api/*` to the services) and Mailpit for e-mail. Prometheus and Grafana start with `--profile monitoring`. Volumes `mongo-data`, `rabbit-data` and `keycloak-data` keep data between runs. |

## GitOps: `deploy/argocd/`

| File | What it does |
| --- | --- |
| `deploy/argocd/hetzner/root-app.yaml` | **The one in use.** The root Application `socialbook-hetzner`. It watches `deploy/argocd/hetzner` on `main` and creates the applications listed there. |
| `deploy/argocd/hetzner/apps.yaml` | The 16 child Applications on the Hetzner node: one per backend service (13), frontend, data and ingress. Each points at its chart folder and sets the Hetzner-specific values, such as the Keycloak realm. |
| `deploy/argocd/hetzner/git-source/bootstrap.yaml` | An in-cluster Git server (Deployment, Service, NetworkPolicy) that Argo CD used before it could reach GitHub. **No longer used.** Kept for reference. |
| `deploy/argocd/bootstrap-app.yaml` | Root Application `socialbook-root` for a generic (non-Hetzner) cluster. It watches `deploy/argocd`. |
| `deploy/argocd/apps.yaml` | The 18 child Applications for a generic cluster: Keycloak, the 13 services, frontend, ingress, Prometheus and Grafana. On Hetzner, `keycloak`, `socialbook-prometheus` and `socialbook-grafana` are created from here as well. |
| `deploy/argocd/data-app.yaml` | Application `socialbook-data` for the MongoDB and RabbitMQ chart on a generic cluster. |

## Backend services: `deploy/backend/<service>/`

Each of the 13 services has its own Helm chart with the same five files. They are: `booklists`, `cover-thumbnailer`, `digest-scheduler`, `email-worker`, `feed-fanout`, `import-worker`, `moderation-worker`, `notifications`, `recommendations`, `reviews`, `search-indexer`, `social`, `users`.

| File | What it does |
| --- | --- |
| `Chart.yaml` | Chart name and version. |
| `values.yaml` | The settings for that service: image repository and **tag** (the commit SHA the image was built from, updated by `docker-publish.yml`), replicas, port 5000, plain environment variables (Mongo database name, Keycloak URL, realm, audience), environment variables taken from Secrets (`MONGODB_URI`, `RABBITMQ_URL`, `INTERNAL_API_KEY`, and so on), CPU/memory requests and limits, and autoscaling. |
| `templates/deployment.yaml` | The Deployment: one container from the image, env and Secret references, readiness and liveness probes on the health route, Prometheus scrape annotations. `replicas` is left out when autoscaling is on, so Argo CD doesn't fight the autoscaler. |
| `templates/service.yaml` | A ClusterIP Service on port 5000, used by the ingress and by other services. |
| `templates/hpa.yaml` | A HorizontalPodAutoscaler, only rendered when `autoscaling.enabled` is true. cover-thumbnailer uses it (1–3 pods at 70 % CPU). |

## Frontend: `deploy/frontend/`

| File | What it does |
| --- | --- |
| `Chart.yaml` | Chart metadata. |
| `values.yaml` | Image and tag, 2 replicas, `rolloutId` (forces a rollout when a new build is published), environment for Nginx. |
| `templates/deployment.yaml` | The Nginx + React Deployment. |
| `templates/service.yaml` | Service for the frontend. |
| `templates/runtime-config.yaml` | ConfigMap with `runtime-config.js`. Still rendered, but the app no longer loads it (sign-in moved to the backend). |

## Data stores: `deploy/data/`

| File | What it does |
| --- | --- |
| `Chart.yaml` | Chart metadata. |
| `values.yaml` | MongoDB 8.0 (5 Gi) and RabbitMQ 4.1 with the management plugin (2 Gi), and the Secret that holds their credentials (`socialbook-data`). |
| `templates/stores.yaml` | Two StatefulSets with persistent volumes and two Services: MongoDB and RabbitMQ. RabbitMQ carries Prometheus annotations for its per-queue metrics on port 15692. |

## Identity: `deploy/keycloak/`

| File | What it does |
| --- | --- |
| `Chart.yaml` | Chart metadata. |
| `values.yaml` | Keycloak 26.2.5, its host `keycloak.204-168-223-99.nip.io`, the certificate issuer, PostgreSQL settings and the realm import. |
| `templates/deployment.yaml` | The Keycloak Deployment (`--import-realm`, proxy headers, health on port 9000). |
| `templates/service.yaml` | Service for Keycloak. |
| `templates/ingress.yaml` | HTTPS Ingress for the Keycloak host with a Let's Encrypt certificate. |
| `templates/secrets.yaml` | Three Secrets: admin login, database credentials, admin-client secret. |
| `templates/postgres-statefulset.yaml` | PostgreSQL that stores Keycloak's users and sessions. |
| `templates/postgres-service.yaml` | Service for PostgreSQL. |
| `templates/postgres-configmap.yaml` | PostgreSQL settings. |
| `templates/postgres-storage.yaml` | PersistentVolumeClaim for the PostgreSQL data. |

## Entrance and certificates: `deploy/ingress/`, `deploy/transport-security/`

| File | What it does |
| --- | --- |
| `deploy/ingress/Chart.yaml` | Chart metadata. |
| `deploy/ingress/values.yaml` | Host `socialbook.204-168-223-99.nip.io`, Traefik class, TLS settings, and the list of `/api/*` paths with the service each one goes to. |
| `deploy/ingress/templates/ingress.yaml` | The Ingress: HTTPS only (`websecure` entrypoint), cert-manager annotation, one rule per path. |
| `deploy/transport-security/Chart.yaml` | Chart metadata. |
| `deploy/transport-security/values.yaml` | Switches for the ACME issuer and the mesh. Both off by default. |
| `deploy/transport-security/templates/acme.yaml` | The `letsencrypt-prod` ClusterIssuer (HTTP-01 through Traefik), when `acme.enabled`. |
| `deploy/transport-security/templates/mesh.yaml` | Istio `PeerAuthentication` with STRICT mTLS per namespace, when `mesh.enabled`. Not rolled out. |

## Monitoring: `deploy/prometheus/`, `deploy/grafana/`

| File | What it does |
| --- | --- |
| `deploy/prometheus/Chart.yaml` | Chart metadata. |
| `deploy/prometheus/values.yaml` | Image, Service, scrape interval and retention. |
| `deploy/prometheus/alerts.yml` | The 9 alert rules: HighErrorRate, SlowResponseTime, EmailDeliveryFailing, QueueBacklog, QueueHasNoConsumer, DeadLettersPresent, ConsumerRetrying, MessagesWaitTooLong, RabbitMQDown. Loaded by the chart with `.Files.Get` and also used by Compose. |
| `deploy/prometheus/templates/configmap.yaml` | Prometheus config: finds pods by their `prometheus.io/scrape` annotations, plus the alert rules. |
| `deploy/prometheus/templates/deployment.yaml` | The Prometheus Deployment. |
| `deploy/prometheus/templates/service.yaml` | Service on port 9090. |
| `deploy/prometheus/templates/rbac.yaml` | ServiceAccount, ClusterRole and ClusterRoleBinding so Prometheus may list pods for discovery. |
| `deploy/grafana/Chart.yaml` | Chart metadata. |
| `deploy/grafana/values.yaml` | Image, Service and the admin Secret. |
| `deploy/grafana/templates/deployment.yaml` | The Grafana Deployment. |
| `deploy/grafana/templates/service.yaml` | Service on port 3000. |
| `deploy/grafana/templates/datasources.yaml` | ConfigMap pointing Grafana at Prometheus. |
| `deploy/grafana/templates/dashboards-config.yaml` | ConfigMap telling Grafana to load dashboards from a folder. |
| `deploy/grafana/templates/dashboards.yaml` | ConfigMap with every JSON file in `deploy/grafana/dashboards/` (Socialbook Overview and Socialbook Messaging). |

## Local monitoring: `deploy/local/`

Used only by `compose.yaml --profile monitoring`.

| File | What it does |
| --- | --- |
| `deploy/local/prometheus.yml` | Scrape jobs `socialbook` (every service by container name) and `rabbitmq`, plus the same `alerts.yml` as the cluster. |
| `deploy/local/grafana/datasources.yaml` | Points local Grafana at local Prometheus. |
| `deploy/local/grafana/dashboards.yaml` | Loads the same dashboard JSON files as the cluster from `/var/lib/grafana/dashboards`. |
