import { Counter, Gauge } from 'prom-client';
import { appMetricsRegistry } from '@socialbook/common';

export const digestRuns = new Counter({
  name: 'digest_runs_total',
  help: 'Weekly digest runs, by result (sent, already_sent, no_activity, error)',
  labelNames: ['result', 'trigger'],
  registers: [appMetricsRegistry],
});

/** One per reader per run: the burst the e-mail worker then has to drain. */
export const digestsPublished = new Counter({
  name: 'digest_events_published_total',
  help: 'digest.weekly events published',
  registers: [appMetricsRegistry],
});

export const lastRun = new Gauge({
  name: 'digest_last_run_timestamp_seconds',
  help: 'Unix time of the last digest run that published',
  registers: [appMetricsRegistry],
});

export const tallied = new Counter({
  name: 'digest_reviews_tallied_total',
  help: 'review.created events counted towards a weekly digest',
  registers: [appMetricsRegistry],
});
