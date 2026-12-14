import { Batcher } from '../src/search/batcher';
import { IndexerService, SEARCH_QUEUE } from '../src/search/indexer.service';

const review = (id: string) => ({ id, user: 'ana', action: 'reviewed', book: 'Dune', rating: 5, review: 'Spice!',
  status: 'review', created_at: new Date().toISOString(), genre: 'sci-fi' });

describe('Batcher', () => {
  afterEach(() => jest.useRealTimers());

  it('flushes when full and resolves every waiter', async () => {
    const flush = jest.fn().mockResolvedValue(undefined);
    const batcher = new Batcher<number>(flush, 3, 10_000);
    await Promise.all([batcher.add(1), batcher.add(2), batcher.add(3)]);
    expect(flush).toHaveBeenCalledWith([1, 2, 3]);
    expect(batcher.size).toBe(0);
  });

  it('flushes a partial batch after the wait', async () => {
    jest.useFakeTimers();
    const flush = jest.fn().mockResolvedValue(undefined);
    const sizes: number[] = [];
    const batcher = new Batcher<number>(flush, 10, 500, (size) => sizes.push(size));
    const done = batcher.add(1);
    expect(flush).not.toHaveBeenCalled();
    jest.advanceTimersByTime(500);
    await done;
    expect(flush).toHaveBeenCalledWith([1]);
    expect(sizes).toEqual([1, 0]);
  });

  it('rejects every waiter of a failed batch so the messages are retried', async () => {
    const batcher = new Batcher<number>(jest.fn().mockRejectedValue(new Error('down')), 2, 10_000);
    const results = await Promise.allSettled([batcher.add(1), batcher.add(2)]);
    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
  });
});

describe('IndexerService', () => {
  function setup() {
    const queue = { configured: true, consumeForever: jest.fn() };
    const documents = {
      bulkWrite: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn(() => ({ exec: jest.fn().mockResolvedValue({ deletedCount: 1 }) })),
    };
    const flaggedRows: { reviewId: string }[] = [];
    const flagged = {
      updateOne: jest.fn(() => ({ exec: jest.fn().mockResolvedValue({}) })),
      find: jest.fn(() => {
        const query: Record<string, jest.Mock> = {};
        query.select = jest.fn(() => query);
        query.lean = jest.fn(() => query);
        query.exec = jest.fn().mockResolvedValue(flaggedRows);
        return query;
      }),
    };
    return { queue, documents, flagged, flaggedRows, service: new IndexerService(queue as any, documents as any, flagged as any) };
  }

  it('writes reviews in one bulk upsert keyed by review id', async () => {
    const { service, documents } = setup();
    await Promise.all(Array.from({ length: 25 }, (_, i) => service.handleEvent('review.created', 'e' + i, review('r' + i))));
    expect(documents.bulkWrite).toHaveBeenCalledTimes(1);
    const ops = documents.bulkWrite.mock.calls[0][0];
    expect(ops).toHaveLength(25);
    expect(ops[0].updateOne).toMatchObject({ filter: { reviewId: 'r0' }, upsert: true });
  });

  it('records and removes a flagged review, and ignores reviews without an id', async () => {
    const { service, documents, flagged } = setup();
    await service.handleEvent('review.flagged', 'f0', { reviewId: 'r1', source: 'comment' });
    expect(flagged.updateOne).not.toHaveBeenCalled();
    await service.handleEvent('review.flagged', 'f1', { reviewId: 'r1', source: 'review' });
    expect(flagged.updateOne).toHaveBeenCalledWith({ reviewId: 'r1' }, { $set: { reviewId: 'r1' } }, { upsert: true });
    expect(documents.deleteMany).toHaveBeenCalledWith({ reviewId: { $in: ['r1'] } });
    await service.handleEvent('review.created', 'e', { ...review('x'), id: undefined });
    expect(service.batcher.size).toBe(0);
  });

  it('removes a review again if its flag arrived while it waited in the buffer', async () => {
    const { service, documents, flaggedRows } = setup();
    flaggedRows.push({ reviewId: 'r7' });
    const pending = service.handleEvent('review.created', 'e', review('r7'));
    await service.batcher.drain();
    await pending;
    expect(documents.bulkWrite).toHaveBeenCalledTimes(1);
    expect(documents.deleteMany).toHaveBeenCalledWith({ reviewId: { $in: ['r7'] } });
  });

  it('drains the buffer on shutdown and prefetches more than one batch', async () => {
    const { service, documents, queue } = setup();
    service.onModuleInit();
    expect(queue.consumeForever).toHaveBeenCalledWith(SEARCH_QUEUE, expect.any(Function), expect.any(Function));
    const pending = service.handleEvent('review.created', 'e', review('r9'));
    await service.onModuleDestroy();
    await pending;
    expect(documents.bulkWrite).toHaveBeenCalledTimes(1);
    expect(SEARCH_QUEUE.prefetch).toBeGreaterThanOrEqual(25);
  });
});
