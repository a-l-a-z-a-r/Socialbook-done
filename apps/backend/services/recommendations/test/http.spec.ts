import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { RecommendationsController } from '../src/recommendations.controller';
import { RecommendationsService } from '../src/recommendations/recommendations.service';

describe('Recommendations API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([RecommendationsController], [
      { provide: RecommendationsService, useValue: {
        suggestionsFor: jest.fn().mockResolvedValue({ strategy: 'popular', basedOn: {}, suggestions: [] }),
      } },
    ], 'recommendations');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['requires authentication', 'GET', '/suggestions', 401, false],
    ['rejects an oversized limit', 'GET', '/suggestions?limit=50', 400, true],
    ['rejects a non-numeric limit', 'GET', '/suggestions?limit=many', 400, true],
  ], () => ({ app, token }));

  it('serves suggestions to the signed-in reader', async () => {
    const response = await app.api('/suggestions?limit=3', { headers: { authorization: 'Bearer ' + token } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ strategy: 'popular' });
  });

  it('reports itself healthy', async () => {
    const response = await app.api('/suggestions/health');
    expect(await response.json()).toMatchObject({ status: 'ok', service: 'recommendations' });
  });
});
