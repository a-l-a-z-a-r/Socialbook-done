import { Counter, Histogram } from 'prom-client';
import { appMetricsRegistry } from '@socialbook/common';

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
