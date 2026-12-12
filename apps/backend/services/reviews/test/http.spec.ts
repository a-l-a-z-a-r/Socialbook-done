import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { QueueService } from '@socialbook/common/queue';
import { AppService } from '../src/app.service';
import { ReviewsController } from '../src/reviews.controller';
import { ReviewsService } from '../src/reviews/reviews.service';

describe('Reviews API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([ReviewsController], [
      { provide: AppService, useValue: {
        hasRequiredReviewFields: jest.fn().mockReturnValue(true),
        health: jest.fn().mockReturnValue({ status: 'ok' }),
        addReviewComment: jest.fn().mockResolvedValue(null),
        addReplyToComment: jest.fn().mockResolvedValue(null),
      } },
      { provide: QueueService, useValue: { enqueueImport: jest.fn().mockResolvedValue(false) } },
      { provide: ReviewsService, useValue: { listRatings: jest.fn().mockResolvedValue([]) } },
    ], 'reviews');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['requires authentication', 'GET', '/feed', 401, false],
    ['rejects oversized feed pages', 'GET', '/feed?limit=101', 400, true],
    ['rejects an out-of-range rating', 'POST', '/reviews', 400, true, { book: 'Dune', rating: 10, genre: 'Sci-Fi', review: 'A review' }],
    ['rejects an unknown book sort', 'GET', '/books?sort=random', 400, false],
    ['rejects an oversized book page', 'GET', '/books?limit=500', 400, false],
    ['returns 404 for a missing review', 'POST', '/reviews/missing/comments', 404, true, { message: 'Hello' }],
    ['returns 404 for a missing parent comment', 'POST', '/comments/missing/replies', 404, true, { message: 'Hello', reviewId: 'missing' }],
    ['reports an unavailable import broker', 'POST', '/imports', 503, true, { query: 'Dune' }],
    ['keeps the ratings export internal', 'GET', '/internal/ratings', 403, false],
  ], () => ({ app, token }));

  it('reports itself healthy', async () => {
    const response = await app.api('/reviews/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok', service: 'reviews' });
  });
});
