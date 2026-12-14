import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ConsumerQueue, EventTopic, QueueService } from '@socialbook/common/queue';
import { importedBooks, importJobs, importJobSeconds } from '../metrics';
import { CatalogBook, CatalogBookDocument } from './catalog-book.schema';
import { ImportJob, ImportJobDocument } from './import-job.schema';
import { OpenLibraryClient, PermanentImportError } from './open-library.client';

export const IMPORT_QUEUE: ConsumerQueue = {
  queue: 'socialbook.import-jobs',
  deadLetterQueue: 'socialbook.import-jobs-dead-letter',
  topics: ['import.requested'],
  // Each job calls an outside API: two at a time keeps us a polite client and
  // makes the queue visibly fill up under load (good for the dashboards).
  prefetch: 2,
  retryDelayMs: 5000,
};

export type ImportResult = 'imported' | 'empty' | 'duplicate' | 'rejected';

/**
 * Consumes import.requested (published by the reviews service's
 * POST /api/imports) and fills this service's own book catalogue.
 * Retries: a network or 5xx error is retried once after 5 s, then the message
 * goes to socialbook.import-jobs-dead-letter. A 4xx is recorded as rejected.
 */
@Injectable()
export class ImportWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ImportWorker.name);
  private stopped = false;

  constructor(
    private readonly queue: QueueService,
    private readonly openLibrary: OpenLibraryClient,
    @InjectModel(ImportJob.name) private readonly jobs: Model<ImportJobDocument>,
    @InjectModel(CatalogBook.name) private readonly books: Model<CatalogBookDocument>,
  ) {}

  onModuleInit() {
    if (this.queue.configured) void this.queue.consumeForever(IMPORT_QUEUE, this.handleEvent.bind(this), () => this.stopped);
  }

  onModuleDestroy() {
    this.stopped = true;
  }

  async handleEvent(_topic: EventTopic, id: string, payload: Record<string, unknown>): Promise<ImportResult> {
    const started = Date.now();
    const timer = importJobSeconds.startTimer();
    let result: ImportResult | 'failed' = 'failed';
    try {
      result = await this.run(id, String(payload.query), payload.source as string | undefined, started);
      return result;
    } finally {
      timer({ result });
      importJobs.inc({ result });
    }
  }

  recentJobs(limit = 20) {
    return this.jobs.find().sort({ createdAt: -1 }).limit(limit)
      .select({ _id: 0, query: 1, source: 1, status: 1, books: 1, durationMs: 1, createdAt: 1 }).lean().exec();
  }

  private async run(id: string, query: string, source: string | undefined, started: number): Promise<ImportResult> {
    if (await this.jobs.exists({ sourceEventId: id })) return 'duplicate';
    let status: ImportResult;
    let found: Awaited<ReturnType<OpenLibraryClient['search']>> = [];
    try {
      found = await this.openLibrary.search(query);
      status = found.length ? 'imported' : 'empty';
    } catch (error) {
      if (!(error instanceof PermanentImportError)) throw error;
      this.logger.warn(error.message);
      status = 'rejected';
    }
    if (found.length) {
      await this.books.bulkWrite(found.map((book) => ({
        updateOne: { filter: { key: book.key }, update: { $set: book }, upsert: true },
      })), { ordered: false });
      importedBooks.inc(found.length);
    }
    try {
      await this.jobs.create({ sourceEventId: id, query, source, status, books: found.length, durationMs: Date.now() - started });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      return 'duplicate';
    }
    return status;
  }
}
