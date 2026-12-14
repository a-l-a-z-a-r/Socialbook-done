import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ConsumerQueue, EventTopic, QueueService } from '@socialbook/common/queue';
import { batchSize, indexedDocuments, indexLagSeconds, pendingDocuments } from '../metrics';
import { Batcher } from './batcher';
import { FlaggedReview, FlaggedReviewDocument } from './flagged-review.schema';
import { SearchDocument, SearchDocumentDoc } from './search-document.schema';

const MAX_BATCH = 25;

export const SEARCH_QUEUE: ConsumerQueue = {
  queue: 'socialbook.search-index',
  deadLetterQueue: 'socialbook.search-index-dead-letter',
  topics: ['review.created', 'review.flagged'],
  // Prefetch must be at least the batch size, or a batch can never fill up.
  prefetch: MAX_BATCH * 2,
};

type IndexDocument = Omit<SearchDocument, 'indexedAt'>;

@Injectable()
export class IndexerService implements OnModuleInit, OnModuleDestroy {
  private stopped = false;
  readonly batcher: Batcher<IndexDocument>;

  constructor(
    private readonly queue: QueueService,
    @InjectModel(SearchDocument.name) private readonly documents: Model<SearchDocumentDoc>,
    @InjectModel(FlaggedReview.name) private readonly flagged: Model<FlaggedReviewDocument>,
  ) {
    this.batcher = new Batcher((items) => this.write(items), MAX_BATCH, 500, (size) => pendingDocuments.set(size));
  }

  onModuleInit() {
    if (this.queue.configured) void this.queue.consumeForever(SEARCH_QUEUE, this.handleEvent.bind(this), () => this.stopped);
  }

  async onModuleDestroy() {
    this.stopped = true;
    await this.batcher.drain();
  }

  async handleEvent(topic: EventTopic, _id: string, payload: Record<string, unknown>) {
    if (topic === 'review.flagged') {
      if (payload.source !== 'review') return; // a flagged comment leaves the review searchable
      const reviewId = String(payload.reviewId);
      // Record first, then delete: a review still in the batch buffer is
      // removed again by the check in write() (order of events does not matter).
      await this.flagged.updateOne({ reviewId }, { $set: { reviewId } }, { upsert: true }).exec();
      await this.remove([reviewId]);
      return;
    }
    if (typeof payload.id !== 'string') return; // nothing stable to key it by
    await this.batcher.add({
      reviewId: payload.id,
      user: String(payload.user),
      book: String(payload.book),
      genre: typeof payload.genre === 'string' ? payload.genre : undefined,
      rating: Number(payload.rating),
      review: String(payload.review),
      createdAt: new Date(String(payload.created_at)),
    });
  }

  search(query: string, limit = 20) {
    return this.documents
      .find({ $text: { $search: query } }, { score: { $meta: 'textScore' }, _id: 0, __v: 0, indexedAt: 0 })
      .sort({ score: { $meta: 'textScore' } })
      .limit(limit)
      .lean()
      .exec();
  }

  private async remove(reviewIds: string[]) {
    const removed = await this.documents.deleteMany({ reviewId: { $in: reviewIds } }).exec();
    indexedDocuments.inc({ operation: 'removed' }, removed.deletedCount ?? 0);
  }

  private async write(items: IndexDocument[]) {
    const indexedAt = new Date();
    await this.documents.bulkWrite(items.map((item) => ({
      updateOne: { filter: { reviewId: item.reviewId }, update: { $set: { ...item, indexedAt } }, upsert: true },
    })), { ordered: false });
    const flagged = await this.flagged.find({ reviewId: { $in: items.map((item) => item.reviewId) } })
      .select({ reviewId: 1, _id: 0 }).lean().exec();
    if (flagged.length) await this.remove(flagged.map((row) => row.reviewId));
    batchSize.observe(items.length);
    indexedDocuments.inc({ operation: 'upserted' }, items.length);
    for (const item of items) {
      const created = item.createdAt.getTime();
      if (!Number.isNaN(created)) indexLagSeconds.observe(Math.max(0, indexedAt.getTime() - created) / 1000);
    }
  }
}
