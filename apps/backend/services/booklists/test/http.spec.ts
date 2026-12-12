import { runHttpCases, startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { BooklistsController } from '../src/booklists/booklists.controller';
import { BooklistsService } from '../src/booklists/booklists.service';

describe('Booklists API over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  let token: string;
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    token = await identity.token();
    app = await startTestApp([BooklistsController], [
      { provide: BooklistsService, useValue: {
        deleteList: jest.fn().mockResolvedValue(false),
        listItems: jest.fn().mockResolvedValue(null),
        findPublicByOwner: jest.fn().mockResolvedValue([{ name: 'Public list' }]),
        findByOwner: jest.fn().mockResolvedValue([{ name: 'Private list' }]),
      } },
    ], 'booklists');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  runHttpCases([
    ['requires authentication for mutations', 'POST', '/booklists', 401, false, { name: 'Books' }],
    ['rejects an empty name', 'POST', '/booklists', 400, true, {}],
    ['returns 404 for a list owned by someone else', 'DELETE', '/booklists/missing', 404, true],
    ['hides private items', 'GET', '/booklists/private-list/items', 404, false],
    ['keeps the public-list lookup internal', 'GET', '/internal/booklists/public/reader', 403, false],
  ], () => ({ app, token }));

  it('accepts the internal key on the public-list lookup', async () => {
    const response = await app.api('/internal/booklists/public/reader', { headers: { authorization: 'Bearer test-internal-key' } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ booklists: [{ name: 'Public list' }] });
  });

  it('only serves private lists to the authenticated owner', async () => {
    const anonymous = await app.api('/booklists/reader');
    expect(await anonymous.json()).toEqual({ booklists: [{ name: 'Public list' }] });
    const owner = await app.api('/booklists/reader', { headers: { authorization: 'Bearer ' + token } });
    expect(await owner.json()).toEqual({ booklists: [{ name: 'Private list' }] });
  });

  it('reports itself healthy', async () => {
    const response = await app.api('/booklists/health');
    expect(await response.json()).toMatchObject({ status: 'ok', service: 'booklists' });
  });
});
