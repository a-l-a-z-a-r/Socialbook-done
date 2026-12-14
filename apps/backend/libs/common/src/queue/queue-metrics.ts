import { Counter, Histogram } from 'prom-client';
import { appMetricsRegistry } from '../metrics/registry';

/**
 * Messaging metrics every service gets for free from QueueService, served on
 * /metrics next to its own. RabbitMQ itself reports queue depth; these report
 * what the services do with the messages (the other half of the picture).
 */
export const eventsPublished = new Counter({
  name: 'socialbook_events_published_total',
  help: 'Events published to the socialbook.events exchange, by topic and result',
  labelNames: ['topic', 'result'],
  registers: [appMetricsRegistry],
});

export const messagesHandled = new Counter({
  name: 'socialbook_messages_handled_total',
  help: 'Messages a consumer finished with: acked, requeued for a retry, or dead-lettered',
  labelNames: ['queue', 'topic', 'result'],
  registers: [appMetricsRegistry],
});

export const messageHandleSeconds = new Histogram({
  name: 'socialbook_message_handle_seconds',
  help: 'Time a consumer spent on one message (handler only)',
  labelNames: ['queue', 'topic'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [appMetricsRegistry],
});

export const messageAgeSeconds = new Histogram({
  name: 'socialbook_message_age_seconds',
  help: 'Time from publish to the start of handling (how long the message waited in RabbitMQ)',
  labelNames: ['queue', 'topic'],
  buckets: [0.01, 0.05, 0.1, 0.5, 1, 5, 15, 60, 300, 1800],
  registers: [appMetricsRegistry],
});
