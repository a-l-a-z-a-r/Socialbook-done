import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { FeedFanoutController } from '../src/feed-fanout.controller';
import { FanoutService } from '../src/feed/fanout.service';

describe('Timeline API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const timeline = jest.fn().mockResolvedValue([{ actor: 'ben', text: 'rated Dune 5/5' }]);
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([FeedFanoutController], [{ provide: FanoutService, useValue: { timeline } }], 'feed-fanout');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['requires authentication', 'GET', '/timeline', 401, false],
    ['rejects an oversized limit', 'GET', '/timeline?limit=500', 400, true],
  ], () => ({ app, token }));

  it("serves the reader's own timeline", async () => {
    const response = await app.api('/timeline?limit=5', { headers: { authorization: 'Bearer ' + token } });
    expect(await response.json()).toEqual({ entries: [{ actor: 'ben', text: 'rated Dune 5/5' }] });
    expect(timeline).toHaveBeenCalledWith('reader', 5);
  });

  it('reports itself healthy', async () => {
    expect(await (await app.api('/timeline/health')).json()).toMatchObject({ service: 'feed-fanout' });
  });
});
