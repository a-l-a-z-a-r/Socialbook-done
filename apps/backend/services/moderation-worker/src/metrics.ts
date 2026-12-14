import { Counter } from 'prom-client';
import { appMetricsRegistry } from '@socialbook/common';

/** Every review or comment checked, by where it came from and the verdict. */
export const moderationVerdicts = new Counter({
  name: 'moderation_verdicts_total',
  help: 'Reviews and comments checked by the moderation worker, by source and verdict',
  labelNames: ['source', 'verdict'],
  registers: [appMetricsRegistry],
});

/** Which rule fired (one text can trip several). */
export const moderationReasons = new Counter({
  name: 'moderation_reasons_total',
  help: 'Moderation rules that fired, by reason',
  labelNames: ['reason'],
  registers: [appMetricsRegistry],
});
