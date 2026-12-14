import { DIGEST_QUEUE, DigestService } from '../src/digest/digest.service';
import { nextMondayAt, previousWeekStart, weekStartOf } from '../src/digest/week';

describe('week helpers', () => {
  it('finds the Monday of a week in UTC', () => {
    expect(weekStartOf(new Date('2026-12-14T10:00:00Z'))).toBe('2026-12-14'); // a Monday
    expect(weekStartOf(new Date('2026-12-20T23:59:00Z'))).toBe('2026-12-14'); // Sunday
    expect(previousWeekStart(new Date('2026-12-16T00:00:00Z'))).toBe('2026-12-07');
  });

  it('schedules the next Monday 08:00 UTC', () => {
    expect(nextMondayAt(new Date('2026-12-14T07:00:00Z')).toISOString()).toBe('2026-12-14T08:00:00.000Z');
    expect(nextMondayAt(new Date('2026-12-14T08:00:00Z')).toISOString()).toBe('2026-12-21T08:00:00.000Z');
  });
});

describe('DigestService', () => {
  const exec = (value: unknown) => ({ exec: jest.fn().mockResolvedValue(value) });

  function setup({ alreadySent = false, count = 3 } = {}) {
    const queue = { configured: true, consumeForever: jest.fn(), publishWeeklyDigest: jest.fn().mockResolvedValue(true) };
    const reviews = {
      create: jest.fn().mockResolvedValue({}),
      countDocuments: jest.fn(() => exec(count)),
      aggregate: jest.fn(() => exec([{ _id: 'Dune', reviews: 2, averageRating: 4.666 }])),
      distinct: jest.fn(() => exec(['ana', 'ben'])),
    };
    const runs = { exists: jest.fn().mockResolvedValue(alreadySent), updateOne: jest.fn(() => exec({})) };
    return { queue, reviews, runs, service: new DigestService(queue as any, reviews as any, runs as any) };
  }

  it('tallies a review under its week and ignores a redelivery', async () => {
    const { service, reviews } = setup();
    await service.handleEvent('review.created', 'e1', { user: 'ana', book: 'Dune', rating: 5, created_at: '2026-12-09T12:00:00Z' });
    expect(reviews.create).toHaveBeenCalledWith(expect.objectContaining({ sourceEventId: 'e1', weekStart: '2026-12-07' }));
    reviews.create.mockRejectedValueOnce({ code: 11000 });
    await expect(service.handleEvent('review.created', 'e1', { user: 'ana', book: 'Dune', rating: 5, created_at: 'x' })).resolves.toBeUndefined();
    reviews.create.mockRejectedValueOnce(new Error('down'));
    await expect(service.handleEvent('review.created', 'e2', {})).rejects.toThrow('down');
  });

  it("publishes last week's digest to every active reader with a deterministic id", async () => {
    const { service, queue, runs } = setup();
    await expect(service.run(new Date('2026-12-14T08:00:00Z'))).resolves.toEqual({ result: 'sent', weekStart: '2026-12-07', recipients: 2 });
    expect(queue.publishWeeklyDigest).toHaveBeenCalledWith(
      { targetUser: 'ana', weekStart: '2026-12-07', reviewCount: 3, topBooks: [{ book: 'Dune', reviews: 2, averageRating: 4.7 }] },
      'digest:2026-12-07:ana');
    expect(runs.updateOne).toHaveBeenCalledWith({ weekStart: '2026-12-07' }, expect.anything(), { upsert: true });
  });

  it('sends a week once unless forced, and skips a quiet week', async () => {
    const sent = setup({ alreadySent: true });
    await expect(sent.service.run(new Date('2026-12-14T08:00:00Z'))).resolves.toMatchObject({ result: 'already_sent' });
    await expect(sent.service.run(new Date('2026-12-14T08:00:00Z'), 'manual', true)).resolves.toMatchObject({ result: 'sent' });
    await expect(setup({ count: 0 }).service.run(new Date())).resolves.toMatchObject({ result: 'no_activity' });
  });

  it("can send the week in progress instead of last week's", async () => {
    const { service, queue } = setup();
    await expect(service.run(new Date('2026-12-16T08:00:00Z'), 'manual', false, true)).resolves.toMatchObject({ weekStart: '2026-12-14' });
    expect(queue.publishWeeklyDigest.mock.calls[0][1]).toBe('digest:2026-12-14:ana');
  });

  it('counts a failed run as an error', async () => {
    const { service, reviews } = setup();
    reviews.countDocuments.mockReturnValueOnce({ exec: jest.fn().mockRejectedValue(new Error('down')) });
    await expect(service.run(new Date())).rejects.toThrow('down');
  });

  it('consumes its queue and arms a timer only when RabbitMQ is configured', () => {
    jest.useFakeTimers();
    const { service, queue } = setup();
    service.onModuleInit();
    expect(queue.consumeForever).toHaveBeenCalledWith(DIGEST_QUEUE, expect.any(Function), expect.any(Function));
    expect(jest.getTimerCount()).toBe(1);
    service.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
  });

  it('runs on the demo interval when DIGEST_EVERY_MINUTES is set', async () => {
    jest.useFakeTimers();
    process.env.DIGEST_EVERY_MINUTES = '1';
    const { service, queue } = setup();
    service.onModuleInit();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(queue.publishWeeklyDigest).toHaveBeenCalled();
    service.onModuleDestroy();
    delete process.env.DIGEST_EVERY_MINUTES;
    jest.useRealTimers();
  });
});
