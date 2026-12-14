import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { DigestSchedulerController } from '../src/digest-scheduler.controller';
import { DigestService } from '../src/digest/digest.service';

describe('Digest API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const run = jest.fn().mockResolvedValue({ result: 'sent', weekStart: '2026-12-07', recipients: 2 });
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([DigestSchedulerController], [{ provide: DigestService, useValue: { run } }], 'digest-scheduler');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['refuses a run without the internal key', 'POST', '/internal/digests/run', 403, false],
    ['refuses a reader token', 'POST', '/internal/digests/run', 403, true],
  ], () => ({ app, token }));

  it('runs the digest with the internal key', async () => {
    const response = await app.api('/internal/digests/run?force=true', {
      method: 'POST', headers: { authorization: 'Bearer test-internal-key' },
    });
    expect(await response.json()).toMatchObject({ result: 'sent', recipients: 2 });
    expect(run).toHaveBeenCalledWith(expect.any(Date), 'manual', true, false);
    await (await app.api('/internal/digests/run?week=current', { method: 'POST', headers: { authorization: 'Bearer test-internal-key' } })).json();
    expect(run).toHaveBeenLastCalledWith(expect.any(Date), 'manual', false, true);
  });

  it('reports itself healthy', async () => {
    expect(await (await app.api('/health')).json()).toMatchObject({ service: 'digest-scheduler' });
  });
});
