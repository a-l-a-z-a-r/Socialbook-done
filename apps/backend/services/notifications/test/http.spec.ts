import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { NotificationsController } from '../src/notifications.controller';
import { NotificationsService } from '../src/notifications/notifications.service';

describe('Notifications API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([NotificationsController], [
      { provide: NotificationsService, useValue: { markRead: jest.fn().mockResolvedValue(null) } },
    ], 'notifications');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['requires authentication', 'GET', '/notifications', 401, false],
    ['returns 404 for an inaccessible notification', 'POST', '/notifications/missing/read', 404, true],
    ['rejects an unauthenticated producer', 'POST', '/internal/notifications', 403, false, {}],
  ], () => ({ app, token }));

  it('reports itself healthy', async () => {
    const response = await app.api('/notifications/health');
    expect(await response.json()).toMatchObject({ status: 'ok', service: 'notifications' });
  });
});
