import { Counter, Gauge, Histogram } from 'prom-client';
import { appMetricsRegistry } from '@socialbook/common';

/** Review written -> searchable. The headline number of any search pipeline. */
export const indexLagSeconds = new Histogram({
  name: 'search_index_lag_seconds',
  help: 'Seconds from a review being written to it being searchable',
  buckets: [0.1, 0.25, 0.5, 1, 2, 5, 15, 60, 300],
  registers: [appMetricsRegistry],
});

/** How full each bulk write was: bigger batches under load, small ones when quiet. */
export const batchSize = new Histogram({
  name: 'search_index_batch_size',
  help: 'Documents per bulk write to the search index',
  buckets: [1, 2, 5, 10, 25, 50, 100],
  registers: [appMetricsRegistry],
});

export const indexedDocuments = new Counter({
  name: 'search_documents_indexed_total',
  help: 'Documents written to (or removed from) the search index',
  labelNames: ['operation'],
  registers: [appMetricsRegistry],
});

export const pendingDocuments = new Gauge({
  name: 'search_index_pending_documents',
  help: 'Documents buffered and waiting for the next bulk write',
  registers: [appMetricsRegistry],
});
