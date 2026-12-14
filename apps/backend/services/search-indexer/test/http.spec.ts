import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { SearchIndexerController } from '../src/search-indexer.controller';
import { IndexerService } from '../src/search/indexer.service';

describe('Search API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const search = jest.fn().mockResolvedValue([{ book: 'Dune' }]);
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([SearchIndexerController], [
      { provide: IndexerService, useValue: { search, batcher: { size: 0 } } },
    ], 'search-indexer');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['requires authentication', 'GET', '/search?q=dune', 401, false],
    ['rejects a one-letter search', 'GET', '/search?q=d', 400, true],
    ['rejects a missing search', 'GET', '/search', 400, true],
  ], () => ({ app, token }));

  it('returns matching reviews', async () => {
    const response = await app.api('/search?q=%20dune%20', { headers: { authorization: 'Bearer ' + token } });
    expect(await response.json()).toEqual({ results: [{ book: 'Dune' }] });
    expect(search).toHaveBeenCalledWith('dune');
  });

  it('reports itself healthy with the buffer size', async () => {
    expect(await (await app.api('/search/health')).json()).toMatchObject({ service: 'search-indexer', pending: 0 });
  });
});
