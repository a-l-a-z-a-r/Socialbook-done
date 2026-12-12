import { startTestApp, startTestIdentity, TestApp, TestIdentity } from '../src/testing';

describe('common app bootstrap', () => {
  let identity: TestIdentity;
  let app: TestApp;
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    app = await startTestApp([], [], 'test');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  it('exposes route metrics with bounded labels', async () => {
    await (await app.api('/unknown-route')).arrayBuffer();
    const metrics = await (await fetch(app.base + '/metrics')).text();
    expect(metrics).toContain('route="unmatched"');
    expect(metrics).not.toContain('unknown-route');
  });
});
