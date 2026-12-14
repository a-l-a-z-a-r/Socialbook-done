import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { ConsumerQueue, EventTopic, QueueService } from '@socialbook/common/queue';
import { bytesSaved, downloadSeconds, resizeSeconds, thumbnails } from '../metrics';
import { Thumbnail, ThumbnailDocument } from './thumbnail.schema';

export const COVER_QUEUE: ConsumerQueue = {
  queue: 'socialbook.cover-thumbnails',
  deadLetterQueue: 'socialbook.cover-thumbnails-dead-letter',
  topics: ['review.created'],
  // CPU-bound: one at a time per pod. To go faster, add pods (competing
  // consumers on the same queue), not prefetch.
  prefetch: 1,
};

const MAX_BYTES = 5 * 1024 * 1024;
export const THUMB_WIDTH = 160;

export type ThumbnailResult = 'created' | 'exists' | 'no_cover' | 'rejected';

export const hashUrl = (url: string) => createHash('sha256').update(url).digest('hex').slice(0, 32);

@Injectable()
export class ThumbnailerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ThumbnailerService.name);
  private stopped = false;
  /** Only covers from these hosts are fetched (no open proxy, no internal addresses). */
  // An entry starting with "." allows that domain's subdomains too (Open
  // Library covers redirect to archive.org mirrors such as ia800100.us.archive.org).
  private readonly allowedHosts = (process.env.COVER_ALLOWED_HOSTS || 'covers.openlibrary.org,archive.org,.archive.org,books.google.com,books.googleusercontent.com')
    .split(',').map((host) => host.trim().toLowerCase()).filter(Boolean);

  constructor(
    private readonly queue: QueueService,
    @InjectModel(Thumbnail.name) private readonly thumbnails: Model<ThumbnailDocument>,
  ) {}

  onModuleInit() {
    if (this.queue.configured) void this.queue.consumeForever(COVER_QUEUE, this.handleEvent.bind(this), () => this.stopped);
  }

  onModuleDestroy() {
    this.stopped = true;
  }

  async handleEvent(_topic: EventTopic, _id: string, payload: Record<string, unknown>, fetchImpl: typeof fetch = fetch) {
    const result = await this.make(typeof payload.coverUrl === 'string' ? payload.coverUrl : '', fetchImpl)
      .catch((error) => { thumbnails.inc({ result: 'error' }); throw error; });
    thumbnails.inc({ result });
    return result;
  }

  find(hash: string) {
    return this.thumbnails.findOne({ hash }).select({ data: 1, _id: 0 }).lean().exec();
  }

  isAllowed(raw: string) {
    try {
      const url = new URL(raw);
      const host = url.hostname.toLowerCase();
      return url.protocol === 'https:'
        && this.allowedHosts.some((entry) => (entry.startsWith('.') ? host.endsWith(entry) : host === entry));
    } catch {
      return false;
    }
  }

  /** Follows up to 3 redirects, each one only to an allowed https host. */
  private async download(url: string, fetchImpl: typeof fetch) {
    let current = url;
    for (let hop = 0; hop <= 3; hop++) {
      const response = await fetchImpl(current, { signal: AbortSignal.timeout(10_000), redirect: 'manual' });
      if (response.status < 300 || response.status >= 400) return response;
      const next = response.headers?.get('location');
      if (!next) return null;
      current = new URL(next, current).toString();
      if (!this.isAllowed(current)) return null;
    }
    return null;
  }

  private async make(url: string, fetchImpl: typeof fetch): Promise<ThumbnailResult> {
    if (!url) return 'no_cover';
    if (!this.isAllowed(url)) return 'rejected';
    const hash = hashUrl(url);
    if (await this.thumbnails.exists({ hash })) return 'exists';

    const stopDownload = downloadSeconds.startTimer();
    const response = await this.download(url, fetchImpl);
    stopDownload();
    if (!response || response.status === 404) return 'rejected';
    if (!response.ok) throw new Error(`Cover host returned ${response.status}`);
    const original = Buffer.from(await response.arrayBuffer());
    if (original.length > MAX_BYTES) return 'rejected';

    const stopResize = resizeSeconds.startTimer();
    let data: Buffer;
    try {
      data = await sharp(original).resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
    } catch {
      this.logger.warn(`Not an image: ${url}`);
      return 'rejected';
    } finally {
      stopResize();
    }

    try {
      await this.thumbnails.create({ hash, sourceUrl: url, data, originalBytes: original.length, createdAt: new Date() });
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return 'exists';
      throw error;
    }
    bytesSaved.inc(Math.max(0, original.length - data.length));
    return 'created';
  }
}
