import { Counter, Histogram } from 'prom-client';
import { appMetricsRegistry } from '@socialbook/common';

/** How many timelines one event was written to (1 event -> N writes). */
export const fanoutRecipients = new Histogram({
  name: 'feed_fanout_recipients',
  help: 'Timelines one event was fanned out to',
  labelNames: ['kind'],
  buckets: [1, 2, 5, 10, 25, 50, 100, 250, 1000],
  registers: [appMetricsRegistry],
});

export const timelineEntries = new Counter({
  name: 'feed_timeline_entries_written_total',
  help: 'Timeline entries written, by kind',
  labelNames: ['kind'],
  registers: [appMetricsRegistry],
});

/** Event time to "visible in followers' timelines". */
export const fanoutLagSeconds = new Histogram({
  name: 'feed_fanout_lag_seconds',
  help: 'Seconds from the review being written to it appearing in follower timelines',
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 15, 60, 300],
  registers: [appMetricsRegistry],
});

export const hiddenEntries = new Counter({
  name: 'feed_entries_hidden_total',
  help: 'Timeline entries hidden because moderation flagged the review',
  registers: [appMetricsRegistry],
});
