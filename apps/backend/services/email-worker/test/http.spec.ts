import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { EmailWorkerController } from '../src/email-worker.controller';
import { EmailPreferencesService } from '../src/email/email-preferences.service';
import { EmailWorker } from '../src/email/email-worker.service';
import { MailerService } from '../src/email/mailer.service';

describe('E-mail worker API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([EmailWorkerController], [
      { provide: EmailPreferencesService, useValue: {
        get: jest.fn().mockResolvedValue({ enabled: false, updatedAt: null }),
        set: jest.fn().mockImplementation((_user, enabled) => Promise.resolve({ enabled, updatedAt: null })),
      } },
      { provide: EmailWorker, useValue: { running: false } },
      { provide: MailerService, useValue: { configured: false } },
    ], 'email-worker');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['preferences require authentication', 'GET', '/email-preferences', 401, false],
    ['preferences reject a non-boolean consent', 'PUT', '/email-preferences', 400, true, { enabled: 'yes' }],
    ['preferences reject unknown fields', 'PUT', '/email-preferences', 400, true, { enabled: true, email: 'x@y.z' }],
  ], () => ({ app, token }));

  it('stores consent for the signed-in reader', async () => {
    const response = await app.api('/email-preferences', {
      method: 'PUT',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    });
    expect(await response.json()).toEqual({ enabled: true, updatedAt: null, deliveryAvailable: false });
  });

  it('reports itself healthy', async () => {
    const response = await app.api('/email-preferences/health');
    expect(await response.json()).toMatchObject({ status: 'ok', service: 'email-worker' });
  });
});
