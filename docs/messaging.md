# Messaging, metrics and dashboards

Six SocialBook services exist mainly to show RabbitMQ, Prometheus and Grafana at work. Each one reads its **own queue**, bound to topics on the shared topic exchange `socialbook.events`. One `review.created` event is copied into six queues, and each service does something different with its copy. An interactive explainer is at [architecture/messaging-services.html](architecture/messaging-services.html).

## The services

| Service | Queue (prefetch) | Topics in | Publishes | What it shows |
| --- | --- | --- | --- | --- |
| **import-worker** | `socialbook.import-jobs` (2) | `import.requested` | — | Slow jobs against an outside API (Open Library), a retry after 5 s, a dead-letter queue, a queue that visibly fills under load |
| **feed-fanout** | `socialbook.feed-fanout` (10) | `review.created`, `booklist.updated`, `review.flagged` | — | Fan-out on write: one review becomes one timeline line per follower (`GET /api/timeline`) |
| **moderation-worker** | `socialbook.moderation` (20) | `review.created`, `review.commented` | `review.flagged` | Event chains: its output is the input of two other services |
| **search-indexer** | `socialbook.search-index` (50) | `review.created`, `review.flagged` | — | Batching: up to 25 reviews per bulk write or 0.5 s, acked only after the write (`GET /api/search?q=`) |
| **cover-thumbnailer** | `socialbook.cover-thumbnails` (1) | `review.created` | — | CPU-bound competing consumers: scale pods, not prefetch (HPA 1–3 pods at 70 % CPU) (`GET /api/covers/<hash>.webp`) |
| **digest-scheduler** | `socialbook.digest-tally` (20) | `review.created` | `digest.weekly` | A scheduled burst: every Monday 08:00 UTC one event per active reader, drained by the e-mail worker |

Every queue has a dead-letter queue named `<queue>-dead-letter`. Two new event contracts live in `apps/backend/libs/common/schemas/events`: `review-flagged.schema.json` and `digest-weekly.schema.json`. The e-mail worker now also consumes `digest.weekly`.

## Event flow

```mermaid
flowchart LR
  R[reviews] -->|review.created| X{{socialbook.events}}
  R -->|review.commented| X
  R -->|import.requested| X
  B[booklists] -->|booklist.updated| X
  X --> IW[import-worker] --> OL[(Open Library)]
  X --> MW[moderation-worker]
  MW -->|review.flagged| X
  X --> FF[feed-fanout] -->|followers?| S[social]
  X --> SI[search-indexer]
  X --> CT[cover-thumbnailer] --> CV[(covers.openlibrary.org)]
  X --> DS[digest-scheduler]
  DS -->|digest.weekly, Mondays| X
  X --> EW[email-worker] --> SMTP[SMTP]
```

The order of `review.created` and `review.flagged` does not matter. feed-fanout and search-indexer record each flag, write first and check afterwards. Whichever event arrives second hides the review. A flagged comment does not hide its review.

## Shared reliability rules (in `@socialbook/common/queue`)

- `consumeForever()` consumes a queue and reconnects every 2 s while RabbitMQ is down.
- A message is acked only after its handler finishes. If the handler throws, the message is requeued once (after `retryDelayMs`, default 2 s). If it fails again, or breaks its JSON schema, it goes to the dead-letter queue.
- Handlers are idempotent: a unique index on the source event ID, an upsert, or a deterministic message ID such as `digest:<week>:<reader>` or `flag:<event id>`.
- Every published message carries a `timestamp`, so consumers can measure how long it waited.

## Metrics

**From RabbitMQ.** The `rabbitmq_prometheus` plugin is on in the official image. The cluster scrapes `:15692/metrics/per-object` through pod annotations (`deploy/data`). This gives one series per queue: `rabbitmq_queue_messages_ready`, `_unacked`, `rabbitmq_queue_consumers`, `rabbitmq_queue_exchange_messages_published_total`, and global counters such as `rabbitmq_global_messages_redelivered_total`.

**From every consumer, automatically** (`apps/backend/libs/common/src/queue/queue-metrics.ts`):

| Metric | Labels | Meaning |
| --- | --- | --- |
| `socialbook_events_published_total` | topic, result | events published (ok, invalid, error) |
| `socialbook_messages_handled_total` | queue, topic, result | acked, retried, dead_lettered, invalid |
| `socialbook_message_handle_seconds` | queue, topic | handler time |
| `socialbook_message_age_seconds` | queue, topic | publish → start of handling (time in the queue) |

**Per service:** `import_jobs_total`, `import_job_duration_seconds`, `import_books_upserted_total`; `feed_fanout_recipients`, `feed_fanout_lag_seconds`, `feed_timeline_entries_written_total`, `feed_entries_hidden_total`; `moderation_verdicts_total`, `moderation_reasons_total`; `search_index_lag_seconds`, `search_index_batch_size`, `search_documents_indexed_total`, `search_index_pending_documents`; `cover_thumbnails_total`, `cover_download_seconds`, `cover_resize_seconds`, `cover_bytes_saved_total`; `digest_runs_total`, `digest_events_published_total`, `digest_last_run_timestamp_seconds`, `digest_reviews_tallied_total`.

## Dashboards and alerts

The Grafana dashboard **Socialbook Messaging** (`deploy/grafana/dashboards/socialbook-messaging.json`) has three rows:

1. RabbitMQ's view of the queues: backlog, messages in flight, messages in, consumers, dead letters, and broker throughput (routed > published shows the fan-out).
2. The services' view: events by topic, messages handled by result, time waiting in the queue, and handler time.
3. One row of panels per service.

The alert rules are in `deploy/prometheus/alerts.yml`:

| Alert | Fires when |
| --- | --- |
| `QueueBacklog` | more than 1000 messages ready on a queue for 5 min |
| `QueueHasNoConsumer` | a queue has messages and no consumer for 5 min |
| `DeadLettersPresent` | any dead-letter queue holds a message for 10 min |
| `ConsumerRetrying` | retries or dead letters above 0.1/s for 10 min |
| `MessagesWaitTooLong` | p95 time in the queue above 60 s for 10 min |
| `RabbitMQDown` | Prometheus cannot scrape RabbitMQ for 5 min |

The dashboards and alert rules are plain files. Helm loads them with `.Files.Get` and `.Files.Glob`, and the local Compose stack mounts the same files.

## Run the demo locally

```bash
docker compose --profile monitoring up --build --wait --wait-timeout 600
node scripts/smoke-compose.mjs          # one end-to-end pass
node scripts/demo-traffic.mjs           # a few minutes of reviews, comments, spam and imports
```

| Open | Address | Sign-in |
| --- | --- | --- |
| Grafana → Socialbook Messaging | <http://localhost:3000> | `admin` / `local-dev-grafana` |
| Prometheus (Alerts tab) | <http://localhost:9090> | — |
| RabbitMQ management UI | <http://localhost:15672> | `socialbook` / `local-dev-rabbit` |
| Mailpit (the digest e-mails) | <http://localhost:8025> | — |

Things worth trying (the first three were checked on the local stack on 14 Dec 2026):

- After recreating one API container, run `docker compose restart frontend`: nginx resolves upstream addresses once, at start.
- **Backlog and recovery.** Run `docker compose stop search-indexer` during `demo-traffic`. `socialbook.search-index` fills up, and `QueueHasNoConsumer` fires after 5 minutes. Run `docker compose start search-indexer` and watch it drain in large batches.
- **Retries and dead letters.** Point `OPEN_LIBRARY_URL` at an address that does not exist and request an import. The message is retried once, then lands in `socialbook.import-jobs-dead-letter`.
- **Competing consumers.** Run `docker compose up -d --scale cover-thumbnailer=3`. The "pods consuming" panel shows 3, and the queue drains three times faster.
- **Scheduled burst.** Run last week's digest now: `docker compose exec digest-scheduler wget -qO- --post-data= --header="Authorization: Bearer local-dev-internal" "http://127.0.0.1:5000/api/internal/digests/run?week=current&force=true"` (`week=current`, because locally every review is from this week). Or set `DIGEST_EVERY_MINUTES: "5"` in `compose.yaml`. Watch `socialbook.email-delivery` fill and drain, and the digests arrive in Mailpit for readers who turned e-mail on.
