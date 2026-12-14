import { Counter, Histogram } from 'prom-client';
import { appMetricsRegistry } from '@socialbook/common';

export const thumbnails = new Counter({
  name: 'cover_thumbnails_total',
  help: 'Cover events handled by the thumbnailer, by result',
  labelNames: ['result'],
  registers: [appMetricsRegistry],
});

/** CPU time of the resize itself (download excluded). */
export const resizeSeconds = new Histogram({
  name: 'cover_resize_seconds',
  help: 'Time to decode, resize and re-encode one cover',
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2],
  registers: [appMetricsRegistry],
});

export const downloadSeconds = new Histogram({
  name: 'cover_download_seconds',
  help: 'Time to download one original cover',
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10],
  registers: [appMetricsRegistry],
});

export const bytesSaved = new Counter({
  name: 'cover_bytes_saved_total',
  help: 'Original bytes minus thumbnail bytes, summed',
  registers: [appMetricsRegistry],
});
