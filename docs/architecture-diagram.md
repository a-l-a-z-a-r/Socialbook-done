# Socialbook architecture diagrams

One page, top to bottom: the **big picture** first, then a closer look at each part.
GitHub draws the diagrams automatically.

1. [The big picture](#1-the-big-picture)
2. [How a request finds its service](#2-how-a-request-finds-its-service)
3. [Services and their data](#3-services-and-their-data)
4. [Signing in](#4-signing-in)
5. [Events through RabbitMQ](#5-events-through-rabbitmq)
6. [From commit to production](#6-from-commit-to-production)
7. [Monitoring](#7-monitoring)
8. [Running it locally](#8-running-it-locally)

---

## 1. The big picture

Everything Socialbook is made of. Follow the numbers: a reader comes in at the top (1), gets the app (2), the app calls the APIs (3), which use the data stores (4) and security (5). Monitoring (6) watches the APIs, and delivery (7) is how new code reaches the server.

Colors: **blue** = what the reader touches · **green** = our services · **gold** = storage · **red** = security · **grey** = tooling.

```mermaid
flowchart TB
    user(["Reader<br/>in a web browser"])

    traefik{{"1 · Traefik ingress<br/>HTTPS front door"}}

    fe["2 · Frontend<br/>React app on nginx"]

    subgraph apis["3 · Backend APIs  (NestJS, one per area)"]
        direction LR
        reviews["Reviews<br/>reviews · books · feed"]
        users["Users<br/>sign-in · profiles"]
        social["Social<br/>friends"]
        booklists["Booklists<br/>lists"]
        notif["Notifications<br/>inbox"]
    end

    subgraph data["4 · Data"]
        direction LR
        mongo[("MongoDB<br/>one database per API")]
        rabbit[["RabbitMQ<br/>events between APIs"]]
    end

    subgraph security["5 · Security"]
        direction LR
        kc["Keycloak<br/>accounts · passwords · tokens"]
        pg[("PostgreSQL")]
        ghlogin["GitHub<br/>sign-in"]
    end

    subgraph ops["6 · Monitoring"]
        direction LR
        prom["Prometheus"]
        graf["Grafana"]
    end

    subgraph ship["7 · Delivery  (GitOps)"]
        direction LR
        dev(["Developer"]) --> repo["GitHub repo"] --> actions["GitHub Actions<br/>test + build"] --> hub[("Docker Hub")]
        argo["Argo CD"]
    end

    openlib["Open Library<br/>book covers"]

    user --> traefik
    traefik -->|"pages"| fe
    traefik -->|"/api/..."| apis
    fe -.->|"cover images"| openlib

    apis -->|"read + write"| mongo
    apis <-->|"publish + consume"| rabbit
    apis -->|"login + check tokens"| kc
    kc --> pg
    kc <-->|"OAuth"| ghlogin

    graf --> prom
    prom -->|"scrape /metrics"| apis

    argo -->|"watches main"| repo
    argo ==>|"deploys"| apis

    classDef entry fill:#1f2a44,stroke:#6b8cff,color:#e8ecff
    classDef app fill:#1e3326,stroke:#4fbf73,color:#e6ffee
    classDef store fill:#3a2c14,stroke:#e0a83a,color:#fff4de
    classDef sec fill:#3a1c24,stroke:#e0607a,color:#ffe6ec
    classDef side fill:#2a2a30,stroke:#9a9aa8,color:#eeeef2
    class user,traefik,fe entry
    class reviews,users,social,booklists,notif app
    class mongo,rabbit,pg,hub store
    class kc,ghlogin sec
    class prom,graf,dev,repo,actions,argo,openlib side
```

**In one sentence each:**

| Part | What it does |
| --- | --- |
| **Traefik** | The front door. Ends HTTPS and sends each URL path to the right service. |
| **Frontend** | The React app the reader sees, served as static files by nginx. |
| **5 APIs** | NestJS services, each owning one area: reviews, users, social, booklists, notifications. |
| **MongoDB** | Stores app data. Each service has its own database and never reads another's. |
| **RabbitMQ** | Carries events between services so they don't have to wait on each other. |
| **Keycloak + PostgreSQL** | Holds accounts and passwords and issues login tokens. Only the backend talks to it. |
| **GitHub sign-in** | Linked to Keycloak, so "Continue with GitHub" works without a separate password. |
| **Open Library** | Supplies book covers and search results for books not yet on Socialbook. |
| **Prometheus + Grafana** | Collect and chart metrics from every API. |
| **GitHub Actions + Docker Hub + Argo CD** | Test, build and deploy every push to `main` automatically. |

---

## 2. How a request finds its service

Traefik looks at the start of the path. In local Docker, the frontend's nginx does the same job with the same rules.

```mermaid
flowchart LR
    browser(["Browser"]) --> traefik{{"Traefik<br/>(nginx locally)"}}

    traefik -->|"/"| fe["Frontend<br/>React app"]

    traefik -->|"/api/feed<br/>/api/shelf<br/>/api/recommendations<br/>/api/reviews<br/>/api/books<br/>/api/comments<br/>/api/imports"| reviews["Reviews API"]

    traefik -->|"/api/signup<br/>/api/login/...<br/>/api/profile<br/>/api/users<br/>/api/admin"| users["Users API"]

    traefik -->|"/api/friends"| social["Social API"]
    traefik -->|"/api/booklists"| booklists["Booklists API"]
    traefik -->|"/api/notifications"| notif["Notifications API"]
```

Every API also serves a health check (`/api/<service>/health`) for Kubernetes probes, `/metrics` for Prometheus (cluster-internal only) and Swagger docs at `/api/docs/<service>`.

---

## 3. Services and their data

Each API is the only owner of its database. When one service needs another's data, it asks over HTTP with a shared internal key, never by reading the other database.

```mermaid
flowchart TB
    subgraph reviews_s["Reviews API"]
        r1["Reviews + ratings"]
        r2["Comments<br/>(with outbox)"]
        r3["Feed, shelf,<br/>recommendations"]
        r4["Book catalog<br/>/api/books"]
    end
    subgraph users_s["Users API"]
        u1["Sign-in / sign-up<br/>via Keycloak"]
        u2["Profiles"]
        u3["Admin"]
    end
    subgraph social_s["Social API"]
        s1["Friends +<br/>followers"]
    end
    subgraph booklists_s["Booklists API"]
        b1["Public / private /<br/>unlisted lists"]
    end
    subgraph notif_s["Notifications API"]
        n1["Inbox"]
        n2["Event consumer"]
    end

    reviews_s --> db_r[("reviews")]
    users_s --> db_u[("users")]
    social_s --> db_s[("social")]
    booklists_s --> db_b[("booklists")]
    notif_s --> db_n[("notifications")]

    social_s -->|"asks for public lists"| booklists_s
    booklists_s -->|"asks for followers"| social_s

    users_s -->|"accounts live here"| kc["Keycloak"]
```

All five databases live in the same MongoDB server (`socialbook-mongo-0`), but are fully separate.

---

## 4. Signing in

Keycloak is the password and security manager, but **the browser never talks to it directly**. The Users API does it on the reader's behalf.

### Username and password

```mermaid
sequenceDiagram
    autonumber
    actor R as Reader
    participant FE as Frontend
    participant U as Users API
    participant KC as Keycloak

    R->>FE: types username + password
    FE->>U: POST /api/login
    U->>KC: password grant
    KC-->>U: access token + refresh token
    U-->>FE: tokens
    Note over FE: kept in sessionStorage
    FE->>U: other API calls with<br/>Authorization: Bearer token
    Note over FE,U: before the token expires
    FE->>U: POST /api/login/refresh
    U->>KC: refresh grant
    KC-->>U: new tokens
    U-->>FE: new tokens
```

### Continue with GitHub

```mermaid
sequenceDiagram
    autonumber
    actor R as Reader
    participant FE as Frontend
    participant U as Users API
    participant KC as Keycloak
    participant GH as GitHub

    R->>FE: clicks "Continue with GitHub"
    FE->>U: GET /api/login/github
    U-->>R: redirect to Keycloak<br/>+ sb_oauth cookie (state, PKCE)
    R->>KC: authorize (kc_idp_hint=github)
    KC->>GH: hands off to GitHub
    GH-->>KC: reader approved
    KC-->>R: redirect to /api/login/github/callback?code=...
    R->>U: callback
    U->>U: check state matches cookie
    U->>KC: exchange code (PKCE verifier)
    KC-->>U: tokens
    U-->>R: redirect to /dashboard<br/>+ sb_handoff cookie (60 s, httpOnly)
    FE->>U: POST /api/login/github/session
    U-->>FE: fresh tokens
```

Tokens never appear in a URL. Both cookies are httpOnly and only sent to `/api/login`.

### How every API checks a token

```mermaid
flowchart LR
    req["Request with<br/>Bearer token"] --> guard{"Keycloak guard<br/>in each API"}
    guard -->|"fetch + cache<br/>public keys (JWKS)"| kc["Keycloak"]
    guard -->|"signature, issuer,<br/>expiry OK"| ok["Handled"]
    guard -->|"anything wrong"| no["401"]
```

---

## 5. Events through RabbitMQ

Services publish events to one **topic exchange**, `socialbook.events`. Queues subscribe to the topics they care about.

```mermaid
flowchart LR
    subgraph producers["Publishers"]
        rev["Reviews API"]
        bl["Booklists API"]
    end

    ex{{"exchange<br/>socialbook.events<br/>(topic)"}}

    subgraph queues["Queues"]
        qn[["socialbook.notifications"]]
        qi[["socialbook.imports"]]
        qd[["socialbook.notification-dead-letter"]]
    end

    rev -->|"review.created"| ex
    rev -->|"review.commented"| ex
    rev -->|"import.requested"| ex
    bl -->|"booklist.updated"| ex

    ex -->|"review.commented"| qn
    ex -->|"booklist.updated"| qn
    ex -->|"import.requested"| qi

    qn -->|"consume + ack"| notif["Notifications API<br/>writes the inbox"]
    qn -.->|"rejected / invalid"| qd

    notif --> db[("notifications DB")]
    fe["Frontend"] -->|"polls /api/notifications<br/>every 10–60 s"| notif
```

**What each event means:**

| Event | Sent when | Who listens |
| --- | --- | --- |
| `review.created` | someone posts a review | nobody yet (no queue is bound) |
| `review.commented` | someone comments on your review | Notifications: "X commented on your review" |
| `booklist.updated` | a public list is created or gets a book | Notifications: tells the owner's followers |
| `import.requested` | someone asks to import books | waits in `socialbook.imports` (no consumer yet) |

**Built-in safety:**
- Every message is checked against a JSON schema before it's used. Bad messages go to the dead-letter queue instead of crashing anything.
- Comments use an **outbox**. The comment is saved first, then a relay publishes the event and retries until RabbitMQ accepts it, so no notification is lost if RabbitMQ is briefly down.
- Publishing uses confirm channels: RabbitMQ acknowledges each message it stored.

---

## 6. From commit to production

GitOps: Git is the single source of truth. Nobody runs `kubectl apply` by hand.

```mermaid
flowchart LR
    dev(["Developer"]) -->|"git push main"| repo["GitHub<br/>Socialbook-done"]

    subgraph ci["GitHub Actions"]
        test["CI<br/>backend tests · frontend build<br/>Helm lint · compose smoke test"]
        pub["Docker Publish<br/>builds 6 images"]
        bot["Bot commit<br/>'deploy images for &lt;sha&gt;'"]
    end

    repo --> test
    test -->|"passed"| pub
    pub -->|"push :&lt;sha&gt;"| hub[("Docker Hub")]
    pub --> bot
    bot -->|"new image tags<br/>in deploy/"| repo

    argo["Argo CD<br/>app socialbook-hetzner"] -->|"watches main"| repo
    argo -->|"syncs Helm charts"| k3s["k3s on Hetzner"]
    k3s -->|"pulls images"| hub
```

Helm charts in `deploy/`: `frontend`, `backend` (one values file per API), `data` (MongoDB + RabbitMQ), `keycloak`, `ingress`, `prometheus`, `grafana`, `transport-security`. Argo CD's root app (`deploy/argocd/hetzner/`) points at all of them.

---

## 7. Monitoring

```mermaid
flowchart LR
    subgraph apis["5 APIs"]
        m["/metrics<br/>requests, latency,<br/>Node.js stats"]
    end
    prom["Prometheus<br/>scrapes every 30 s"] -->|"pull"| m
    graf["Grafana<br/>SocialBook dashboard"] -->|"queries"| prom
    you(["You"]) -->|"kubectl port-forward<br/>localhost:3000"| graf
```

Prometheus and Grafana are not exposed to the internet. Open them with `kubectl port-forward` (see `docs/deployment.md`).

---

## 8. Running it locally

`docker compose up --build` starts the same system on one machine. The frontend's nginx takes Traefik's place.

```mermaid
flowchart LR
    you(["You"]) -->|"localhost:5173"| fe["Frontend<br/>nginx routes /api/..."]
    fe --> apis["reviews · users · social<br/>booklists · notifications"]
    apis --> mongo[("mongo:8.0")]
    apis --> rabbit[["rabbitmq:4.1"]]
    apis --> kc["Keycloak<br/>localhost:8081"]
```
