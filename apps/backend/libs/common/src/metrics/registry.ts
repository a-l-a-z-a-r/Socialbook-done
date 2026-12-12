import { Registry } from 'prom-client';

/**
 * Registry for a service's own business metrics (as opposed to the HTTP
 * metrics every service gets from app-bootstrap). A service registers its
 * counters here and they are served on /metrics next to the HTTP metrics.
 */
export const appMetricsRegistry = new Registry();
