import sharp from 'sharp';
import { COVER_QUEUE, hashUrl, THUMB_WIDTH, ThumbnailerService } from '../src/covers/thumbnailer.service';

const cover = 'https://covers.openlibrary.org/b/id/42-L.jpg';

async function jpeg(width = 600, height = 900) {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } }).jpeg().toBuffer();
}

const serve = (status: number, body: Buffer = Buffer.alloc(0)) => jest.fn().mockResolvedValue({
  status, ok: status < 300, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length),
}) as unknown as typeof fetch;

function setup(exists = false) {
  const queue = { configured: true, consumeForever: jest.fn() };
  const model = { exists: jest.fn().mockResolvedValue(exists), create: jest.fn().mockResolvedValue({}) };
  return { queue, model, service: new ThumbnailerService(queue as any, model as any) };
}

describe('ThumbnailerService', () => {
  it('makes a 160 px WebP thumbnail keyed by the URL hash', async () => {
    const { service, model } = setup();
    await expect(service.handleEvent('review.created', 'e', { coverUrl: cover }, serve(200, await jpeg()))).resolves.toBe('created');
    const saved = model.create.mock.calls[0][0];
    expect(saved.hash).toBe(hashUrl(cover));
    const meta = await sharp(saved.data).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: THUMB_WIDTH });
    expect(saved.data.length).toBeLessThan(saved.originalBytes);
  });

  it.each([
    ['no cover', {}, 'no_cover'],
    ['a host that is not allowed', { coverUrl: 'https://evil.example/x.jpg' }, 'rejected'],
    ['plain http', { coverUrl: 'http://covers.openlibrary.org/b/id/1.jpg' }, 'rejected'],
    ['not a URL', { coverUrl: 'nope' }, 'rejected'],
  ])('skips %s without downloading', async (_title, payload, result) => {
    const { service } = setup();
    const fetchImpl = serve(200);
    await expect(service.handleEvent('review.created', 'e', payload, fetchImpl)).resolves.toBe(result);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('skips covers it already has, missing covers and non-images', async () => {
    await expect(setup(true).service.handleEvent('review.created', 'e', { coverUrl: cover }, serve(200))).resolves.toBe('exists');
    await expect(setup().service.handleEvent('review.created', 'e', { coverUrl: cover }, serve(404))).resolves.toBe('rejected');
    await expect(setup().service.handleEvent('review.created', 'e', { coverUrl: cover }, serve(200, Buffer.from('<html>')))).resolves.toBe('rejected');
  });

  it('follows a redirect to an allowed mirror but not to another host', async () => {
    const image = await jpeg(200, 300);
    const hop = (location: string) => ({ status: 302, ok: false, headers: new Headers({ location }) });
    const ok = { status: 200, ok: true, arrayBuffer: async () => image.buffer.slice(image.byteOffset, image.byteOffset + image.length) };
    const toMirror = jest.fn().mockResolvedValueOnce(hop('https://ia800100.us.archive.org/x.jpg')).mockResolvedValueOnce(ok);
    await expect(setup().service.handleEvent('review.created', 'e', { coverUrl: cover }, toMirror as any)).resolves.toBe('created');
    expect(toMirror.mock.calls[1][0]).toBe('https://ia800100.us.archive.org/x.jpg');
    const elsewhere = jest.fn().mockResolvedValueOnce(hop('https://evil.example/x.jpg'));
    await expect(setup().service.handleEvent('review.created', 'e', { coverUrl: cover }, elsewhere as any)).resolves.toBe('rejected');
    expect(elsewhere).toHaveBeenCalledTimes(1);
    const loop = jest.fn().mockResolvedValue(hop('https://archive.org/again'));
    await expect(setup().service.handleEvent('review.created', 'e', { coverUrl: cover }, loop as any)).resolves.toBe('rejected');
    expect(loop).toHaveBeenCalledTimes(4);
    expect(setup().service.isAllowed('https://notarchive.org/x')).toBe(false);
  });

  it('throws on a server error so the message is retried', async () => {
    await expect(setup().service.handleEvent('review.created', 'e', { coverUrl: cover }, serve(503))).rejects.toThrow('503');
  });

  it('treats a lost insert race as exists, and consumes one message at a time', async () => {
    const { service, model, queue } = setup();
    model.create.mockRejectedValueOnce({ code: 11000 });
    await expect(service.handleEvent('review.created', 'e', { coverUrl: cover }, serve(200, await jpeg(100, 150)))).resolves.toBe('exists');
    service.onModuleInit();
    expect(queue.consumeForever).toHaveBeenCalledWith(COVER_QUEUE, expect.any(Function), expect.any(Function));
    expect(COVER_QUEUE.prefetch).toBe(1);
    service.onModuleDestroy();
  });
});
