import { validateAgainstSchema } from '../src/schema/schema-validator';
import { appMetricsRegistry } from '../src/metrics/registry';
import '../src/queue/queue-metrics';

describe('review.flagged and digest.weekly contracts', () => {
  const flagged = {
    reviewId: 'r1', user: 'reader', source: 'review', reasons: ['shouting'], flagged_at: '2026-12-14T10:00:00Z',
  };

  it('accepts a valid review.flagged event', () => {
    expect(validateAgainstSchema('events/review-flagged.schema.json', flagged)).toEqual({ valid: true });
  });

  it.each([
    ['an empty reasons list', { ...flagged, reasons: [] }],
    ['an unknown reason', { ...flagged, reasons: ['rude'] }],
    ['reasons that are not a list', { ...flagged, reasons: 'shouting' }],
    ['an unknown source', { ...flagged, source: 'profile' }],
  ])('rejects %s', (_title, payload) => {
    expect(validateAgainstSchema('events/review-flagged.schema.json', payload).valid).toBe(false);
  });

  const digest = {
    targetUser: 'reader', weekStart: '2026-12-07', reviewCount: 3,
    topBooks: [{ book: 'Dune', reviews: 2, averageRating: 4.5 }],
  };

  it('accepts a valid digest.weekly event', () => {
    expect(validateAgainstSchema('events/digest-weekly.schema.json', digest)).toEqual({ valid: true });
  });

  it.each([
    ['a fractional review count', { ...digest, reviewCount: 2.5 }],
    ['a date-time instead of a date', { ...digest, weekStart: '2026-12-07T00:00:00Z' }],
    ['a book entry with an extra field', { ...digest, topBooks: [{ ...digest.topBooks[0], cover: 'x' }] }],
    ['a rating above 5', { ...digest, topBooks: [{ ...digest.topBooks[0], averageRating: 6 }] }],
    ['more than five books', { ...digest, topBooks: Array(6).fill(digest.topBooks[0]) }],
  ])('rejects %s', (_title, payload) => {
    expect(validateAgainstSchema('events/digest-weekly.schema.json', payload).valid).toBe(false);
  });

  it('serves the messaging metrics on the shared registry', async () => {
    const text = await appMetricsRegistry.metrics();
    for (const name of ['socialbook_events_published_total', 'socialbook_messages_handled_total',
      'socialbook_message_handle_seconds', 'socialbook_message_age_seconds']) {
      expect(text).toContain(name);
    }
  });
});
