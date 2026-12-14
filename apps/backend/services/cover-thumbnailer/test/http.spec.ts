import { startTestApp, startTestIdentity, TestApp, TestIdentity } from '@socialbook/common/testing';
import { CoverThumbnailerController } from '../src/cover-thumbnailer.controller';
import { hashUrl, ThumbnailerService } from '../src/covers/thumbnailer.service';

describe('Cover thumbnails over HTTP', () => {
  let identity: TestIdentity;
  let app: TestApp;
  const hash = hashUrl('https://covers.openlibrary.org/b/id/1-L.jpg');
  const saved = { ...process.env };

  beforeAll(async () => {
    identity = await startTestIdentity();
    app = await startTestApp([CoverThumbnailerController], [{
      provide: ThumbnailerService,
      useValue: {
        find: jest.fn(async (h: string) => (h === hash ? { data: Buffer.from('webp-bytes') } : null)),
        isAllowed: (url: string) => url.startsWith('https://covers.openlibrary.org/'),
      },
    }], 'cover-thumbnailer');
  });

  afterAll(async () => {
    await app?.close();
    await identity?.close();
    process.env = saved;
  });

  it('serves a stored thumbnail as cacheable WebP', async () => {
    const response = await app.api(`/covers/${hash}.webp`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('cache-control')).toContain('immutable');
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('webp-bytes');
  });

  it.each(['0'.repeat(32) + '.webp', 'not-a-hash.webp', '../etc.webp'])('answers 404 for %s', async (file) => {
    const response = await app.api('/covers/' + encodeURIComponent(file));
    expect(response.status).toBe(404);
    await response.arrayBuffer();
  });

  it('looks up the thumbnail path of an allowed cover', async () => {
    const ok = await app.api('/covers/lookup?url=' + encodeURIComponent('https://covers.openlibrary.org/b/id/1-L.jpg'));
    expect(await ok.json()).toEqual({ path: `/api/covers/${hash}.webp` });
    const bad = await app.api('/covers/lookup?url=' + encodeURIComponent('https://evil.example/x'));
    expect(bad.status).toBe(400);
    await bad.arrayBuffer();
  });

  it('reports itself healthy', async () => {
    expect(await (await app.api('/covers/health')).json()).toMatchObject({ service: 'cover-thumbnailer' });
  });
});
