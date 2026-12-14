import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { ImportWorkerController } from '../src/import-worker.controller';
import { ImportWorker } from '../src/imports/import-worker.service';

describe('Import worker API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([ImportWorkerController], [
      { provide: ImportWorker, useValue: { recentJobs: jest.fn().mockResolvedValue([{ query: 'dune', status: 'imported' }]) } },
    ], 'import-worker');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([['requires authentication for the job list', 'GET', '/import-jobs', 401, false]], () => ({ app, token }));

  it('lists recent jobs to a signed-in reader', async () => {
    const response = await app.api('/import-jobs', { headers: { authorization: 'Bearer ' + token } });
    expect(await response.json()).toEqual({ jobs: [{ query: 'dune', status: 'imported' }] });
  });

  it('reports itself healthy', async () => {
    expect(await (await app.api('/import-jobs/health')).json()).toMatchObject({ status: 'ok', service: 'import-worker' });
  });
});
