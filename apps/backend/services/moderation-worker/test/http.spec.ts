import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { ModerationWorkerController } from '../src/moderation-worker.controller';
import { ModerationWorker } from '../src/moderation/moderation-worker.service';

describe('Moderation API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const recentFlags = jest.fn().mockResolvedValue([{ reviewId: 'r1' }]);
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([ModerationWorkerController], [
      { provide: ModerationWorker, useValue: { recentFlags } },
    ], 'moderation-worker');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['requires authentication', 'GET', '/moderation/flags', 401, false],
    ['refuses readers who are not admins', 'GET', '/moderation/flags', 403, true],
  ], () => ({ app, token }));

  it('lists flags to an admin', async () => {
    const admin = await identity.token(['reader', 'admin']);
    const response = await app.api('/moderation/flags', { headers: { authorization: 'Bearer ' + admin } });
    expect(await response.json()).toEqual({ flags: [{ reviewId: 'r1' }] });
  });

  it("shows a reader only their own flags", async () => {
    const response = await app.api('/moderation/flags/mine', { headers: { authorization: 'Bearer ' + token } });
    expect(response.status).toBe(200);
    await response.json();
    expect(recentFlags).toHaveBeenLastCalledWith(50, 'reader');
  });

  it('reports itself healthy', async () => {
    expect(await (await app.api('/moderation/health')).json()).toMatchObject({ service: 'moderation-worker' });
  });
});
