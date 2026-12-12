import { RatingConsumer } from '../src/recommendations/rating-consumer.service';
import { RecommendationsService } from '../src/recommendations/recommendations.service';

const chain = (value: unknown) => {
  const query: Record<string, jest.Mock> = {};
  for (const name of ['select', 'limit', 'lean', 'sort']) query[name] = jest.fn(() => query);
  query.exec = jest.fn().mockResolvedValue(value);
  return query;
};

describe('RecommendationsService', () => {
  it('stores a new rating and reports a late, older one as stale', async () => {
    const model = {
      updateOne: jest.fn()
        .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue({}) })
        .mockReturnValueOnce({ exec: jest.fn().mockRejectedValue({ code: 11000 }) }),
    };
    const service = new RecommendationsService(model as any);
    const input = { user: 'me', book: 'Dune', rating: 5, ratedAt: new Date('2026-01-02') };
    await expect(service.upsertRating(input)).resolves.toBe('stored');
    await expect(service.upsertRating({ ...input, ratedAt: new Date('2026-01-01') })).resolves.toBe('stale');
    expect(model.updateOne.mock.calls[0][0]).toEqual({ user: 'me', book: 'Dune', ratedAt: { $lte: input.ratedAt } });
  });

  it('rethrows database errors other than a duplicate key', async () => {
    const model = { updateOne: jest.fn(() => ({ exec: jest.fn().mockRejectedValue(new Error('down')) })) };
    await expect(new RecommendationsService(model as any)
      .upsertRating({ user: 'a', book: 'b', rating: 3, ratedAt: new Date() })).rejects.toThrow('down');
  });

  it('uses collaborative filtering when similar readers exist', async () => {
    const rows = [
      { user: 'me', book: 'Dune', rating: 5 },
      { user: 'twin', book: 'Dune', rating: 5 },
      { user: 'twin', book: 'Hyperion', rating: 5 },
    ];
    const model = {
      find: jest.fn().mockReturnValueOnce(chain([{ book: 'Dune' }])).mockReturnValueOnce(chain(rows)),
      distinct: jest.fn(() => ({ exec: jest.fn().mockResolvedValue(['twin']) })),
    };
    const result = await new RecommendationsService(model as any).suggestionsFor('me', 5);
    expect(result.strategy).toBe('collaborative');
    expect(result.basedOn).toEqual({ ratedBooks: 1, similarReaders: 1 });
    expect(result.suggestions[0].book).toBe('Hyperion');
  });

  it('falls back to popular books for a reader with no ratings', async () => {
    const model = {
      find: jest.fn(() => chain([])),
      distinct: jest.fn(() => ({ exec: jest.fn().mockResolvedValue([]) })),
      aggregate: jest.fn(() => ({ exec: jest.fn().mockResolvedValue([{ _id: 'Dune', avg: 4.5, count: 3, genre: 'Sci-Fi' }]) })),
    };
    const result = await new RecommendationsService(model as any).suggestionsFor('new-reader', 5);
    expect(result.strategy).toBe('popular');
    expect(result.suggestions).toEqual([
      { book: 'Dune', genre: 'Sci-Fi', predictedRating: 4.5, supporters: 3, reason: 'Popular with SocialBook readers' },
    ]);
  });
});

describe('RatingConsumer', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });

  it('turns a review.created event into a rating', async () => {
    const service = { upsertRating: jest.fn().mockResolvedValue('stored') };
    const consumer = new RatingConsumer({ configured: false } as any, service as any);
    await consumer.handleEvent('review.created', 'id', {
      user: 'me', book: 'Dune', rating: 5, genre: 'Sci-Fi', created_at: '2026-01-01T00:00:00.000Z',
    });
    expect(service.upsertRating).toHaveBeenCalledWith({
      user: 'me', book: 'Dune', rating: 5, genre: 'Sci-Fi', ratedAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  });

  it('backfills every page from the reviews service when its database is empty', async () => {
    process.env.REVIEWS_SERVICE_URL = 'http://reviews:5000';
    process.env.INTERNAL_API_KEY = 'key';
    const service = { count: jest.fn().mockResolvedValue(0), upsertRating: jest.fn().mockResolvedValue('stored') };
    const pages = [
      { ratings: [{ id: '1', user: 'a', book: 'Dune', rating: 5, genre: 'Sci-Fi', created_at: '2026-01-01' }], next: '1' },
      { ratings: [{ id: '2', user: 'b', book: 'Emma', rating: 4, created_at: '2026-01-02' }], next: null },
    ];
    const fetchImpl = jest.fn(async () => ({ ok: true, json: async () => pages.shift() }));
    const consumer = new RatingConsumer({ configured: false } as any, service as any);
    await expect(consumer.backfill(fetchImpl as any)).resolves.toBe(2);
    expect(String((fetchImpl.mock.calls as any)[1][0])).toBe('http://reviews:5000/api/internal/ratings?after=1');
    expect((fetchImpl.mock.calls as any)[0][1].headers).toEqual({ Authorization: 'Bearer key' });
  });

  it('skips the backfill when ratings already exist', async () => {
    process.env.REVIEWS_SERVICE_URL = 'http://reviews:5000';
    process.env.INTERNAL_API_KEY = 'key';
    const fetchImpl = jest.fn();
    const consumer = new RatingConsumer({ configured: false } as any, { count: jest.fn().mockResolvedValue(7) } as any);
    await expect(consumer.backfill(fetchImpl as any)).resolves.toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
