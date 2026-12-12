# E-mail notifications

The e-mail worker (`apps/backend/services/email-worker`) sends a short e-mail when someone comments on your review, replies to your comment or updates a booklist you follow, **if you turned e-mail on in your profile**. It is the same event as the in-app notification, delivered by a second, independent consumer.

## How it works

```mermaid
sequenceDiagram
  participant X as RabbitMQ socialbook.events
  participant Q as socialbook.email-delivery
  participant W as E-mail worker
  participant DB as email DB
  participant K as Keycloak
  participant S as SMTP (Gmail)
  X->>Q: review.commented / booklist.updated
  Q->>W: deliver (prefetch 5, TTL 24 h)
  W->>DB: receipt for this message ID? (yes: ack, done)
  W->>DB: has targetUser opted in? (no: ack, done)
  W->>K: look up targetUser's address (service account)
  W->>S: send over TLS
  W->>DB: store receipt (message ID, user, type)
  W-->>Q: ack
```

| Design choice | Why |
| --- | --- |
| Own queue, separate from notifications | SMTP being slow or down never delays in-app notifications; the worker can be redeployed alone. |
| Opt-in, off by default | Consent: no row (or `enabled: false`) means no e-mail. Every e-mail explains how to turn it off. |
| Address looked up in Keycloak at send time | Events carry usernames only; addresses never sit on the bus or in a second database. |
| Receipt keyed by RabbitMQ message ID (unique index) | A redelivered message is recognised and not sent twice. |
| Send first, then store the receipt | At-least-once: a crash in between can cause one duplicate e-mail, never a lost one. |
| Message TTL 24 h | An e-mail about yesterday's comment is noise; old messages expire instead of piling up. |
| Retry once, then dead-letter | Same policy as the other consumers (`socialbook.email-dead-letter`). |
| Receipts expire after 30 days (TTL index) | Data minimisation. |
| No SMTP configured: worker does not start consuming | Nothing piles up; the profile page says delivery is not set up yet. |

Results are counted in `email_notifications_total{type,result}` (`sent`, `duplicate`, `opted_out`, `no_email`, `no_target`, `error`) and SMTP latency in `email_smtp_send_seconds`; both are on the Grafana dashboard.

## API

| Method and path | Access | Body and response |
| --- | --- | --- |
| `GET /api/email-preferences` | Signed-in reader | `{ enabled, updatedAt, deliveryAvailable }` |
| `PUT /api/email-preferences` | Signed-in reader | Body `{ "enabled": true }`; same response |
| `GET /api/email-preferences/health` | Public | `{ status, service, smtp: "configured" \| "not configured" }` |

The toggle is on the reader's own profile page in the web app.

## Local development

`docker compose up` starts **Mailpit**, a fake SMTP server that catches every message. Open <http://localhost:8025> to see the e-mails. To test: create two accounts, turn on e-mail for the first, post a review as the first, comment on it as the second, then check Mailpit.

## Production (Gmail)

1. In the Google account that will send the mail, turn on 2-Step Verification and create an **App password** (Google Account → Security → App passwords).
2. Create the Secret by hand (never commit it):

   ```bash
   kubectl -n socialbook create secret generic socialbook-email \
     --from-literal=SMTP_USER='<sender>@gmail.com' \
     --from-literal=SMTP_PASS='<16-character app password>' \
     --from-literal=MAIL_FROM='SocialBook <<sender>@gmail.com>'
   kubectl -n socialbook rollout restart deployment socialbook-email-worker
   ```

3. Check `GET /api/email-preferences/health` says `"smtp": "configured"`.

Host, port and TLS mode are in `deploy/backend/values/email-worker.yaml` (`smtp.gmail.com`, port 465, implicit TLS). `SMTP_REQUIRE_TLS` defaults to true, so the worker never falls back to plain text. Gmail limits a personal account to roughly 500 messages a day, which is plenty for the course; a real deployment would use a transactional e-mail provider.

## Configuration reference

| Variable | Required | Meaning |
| --- | --- | --- |
| `SMTP_HOST`, `MAIL_FROM` | for delivery | Without both, delivery is off and the worker only serves preferences |
| `SMTP_PORT` | no | Default 587 |
| `SMTP_SECURE` | no | `true` = TLS from the first byte (465); otherwise STARTTLS |
| `SMTP_REQUIRE_TLS` | no | Default true; set `false` only for Mailpit |
| `SMTP_USER`, `SMTP_PASS` | for Gmail | Account and App password |
| `APP_URL` | no | Base of the link in the e-mail |
| `KEYCLOAK_ADMIN_CLIENT_ID`, `KEYCLOAK_ADMIN_CLIENT_SECRET` | yes | Service account used to look up addresses (same one the users service uses) |
