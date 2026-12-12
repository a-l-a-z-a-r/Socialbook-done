import { Counter, Histogram, Registry } from 'prom-client';

/**
 * Business metrics (as opposed to the HTTP metrics every service gets from
 * app-bootstrap). Defined once per process at module load, so they are never
 * registered twice. Served on /metrics next to the HTTP metrics.
 */
export const appMetricsRegistry = new Registry();

/** How long one "readers like you" computation takes. */
export const recommendationDuration = new Histogram({
  name: 'recommendations_compute_seconds',
  help: 'Time to compute collaborative-filtering suggestions for one reader',
  labelNames: ['outcome'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2],
  registers: [appMetricsRegistry],
});

/** Rating events the recommendations service consumed, by result. */
export const ratingEvents = new Counter({
  name: 'recommendations_rating_events_total',
  help: 'review.created events consumed by the recommendations service',
  labelNames: ['result'],
  registers: [appMetricsRegistry],
});

/** E-mail notifications handled by the e-mail worker, by result. */
export const emailsTotal = new Counter({
  name: 'email_notifications_total',
  help: 'Notification e-mails handled by the e-mail worker',
  labelNames: ['type', 'result'],
  registers: [appMetricsRegistry],
});

/** Time spent talking to the SMTP server (Gmail). */
export const smtpDuration = new Histogram({
  name: 'email_smtp_send_seconds',
  help: 'Duration of SMTP send calls',
  buckets: [0.1, 0.25, 0.5, 1, 2, 5, 10],
  registers: [appMetricsRegistry],
});
