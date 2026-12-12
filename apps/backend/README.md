# SocialBook backend

Seven independent NestJS microservices and one small shared library.

```
services/reviews          services/users            services/social
services/booklists        services/notifications    services/recommendations
services/email-worker     libs/common  (@socialbook/common)
```

Each service is its own project: its own `package.json` (only the libraries it uses), `src/`, `test/`, `Dockerfile` and image, and its own CI job. Services do not import each other's code or read each other's databases; they talk over HTTP and RabbitMQ events.

`@socialbook/common` holds what every service would otherwise copy: the Keycloak guards, the app bootstrap (validation, CORS, metrics, Swagger), the MongoDB connection, the RabbitMQ client and the event contracts. Services install it like a published package (`.npmrc` has `install-links=true`, so they get a real copy, not a symlink). Services that don't use messaging never load `amqplib`, because the queue is a separate entry point: `@socialbook/common/queue`.

## Work on one service

```bash
# once, and again after changing libs/common
cd libs/common && npm ci && npm run build

cd ../../services/reviews
npm ci            # reinstalls the library copy too
npm run build
npm test
```

## Build one image

The build context is this folder, so the image can include the shared library:

```bash
docker build -f services/reviews/Dockerfile -t socialbook-reviews .
```

The image contains `dist/` for that service, its production `node_modules` and the library. It contains no other service's code.
