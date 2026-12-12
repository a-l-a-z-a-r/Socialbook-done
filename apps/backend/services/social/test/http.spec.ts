import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { BooklistsClientService } from '../src/booklists-client.service';
import { FriendsService } from '../src/friends/friends.service';
import { SocialController } from '../src/social.controller';

describe('Social API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([SocialController], [
      { provide: FriendsService, useValue: {} },
      { provide: BooklistsClientService, useValue: { listPublicByOwner: jest.fn().mockRejectedValue(new Error('Unavailable')) } },
    ], 'social');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['requires authentication', 'GET', '/friends', 401, false],
    ['rejects adding yourself', 'POST', '/friends', 400, true, { friendId: 'reader' }],
    ['reports an unavailable Booklists API', 'GET', '/friends/another-reader/booklists', 503, true],
    ['keeps follower lookup internal', 'GET', '/internal/followers/reader', 403, false],
  ], () => ({ app, token }));

  it('rejects an ID token used as a bearer token', async () => {
    const response = await app.api('/friends', { headers: { authorization: 'Bearer ' + await identity.idToken() } });
    expect(response.status).toBe(401);
    await response.arrayBuffer();
  });

  it('reports itself healthy', async () => {
    const response = await app.api('/social/health');
    expect(await response.json()).toMatchObject({ status: 'ok', service: 'social' });
  });
});
