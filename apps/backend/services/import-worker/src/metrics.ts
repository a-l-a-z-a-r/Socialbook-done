import { Counter, Histogram } from 'prom-client';
import { appMetricsRegistry } from '@socialbook/common';

/** Import jobs finished, by result (imported, empty, duplicate, rejected, failed). */
export const importJobs = new Counter({
  name: 'import_jobs_total',
  help: 'import.requested jobs handled by the import worker, by result',
  labelNames: ['result'],
  registers: [appMetricsRegistry],
});

/** Books written to the catalogue (new or refreshed). */
export const importedBooks = new Counter({
  name: 'import_books_upserted_total',
  help: 'Books written to the import worker catalogue',
  registers: [appMetricsRegistry],
});

/** Wall-clock time of one job, including the Open Library call. */
export const importJobSeconds = new Histogram({
  name: 'import_job_duration_seconds',
  help: 'Duration of one import job',
  labelNames: ['result'],
  buckets: [0.1, 0.25, 0.5, 1, 2, 5, 10, 20],
  registers: [appMetricsRegistry],
});
