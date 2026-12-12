import { Counter, Histogram } from 'prom-client';
import { appMetricsRegistry } from '@socialbook/common';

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
