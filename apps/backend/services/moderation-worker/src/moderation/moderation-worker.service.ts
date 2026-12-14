import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ConsumerQueue, EventTopic, QueueService } from '@socialbook/common/queue';
import { moderationReasons, moderationVerdicts } from '../metrics';
import { Flag, FlagDocument } from './flag.schema';
import { checkText } from './rules';

export const MODERATION_QUEUE: ConsumerQueue = {
  queue: 'socialbook.moderation',
  deadLetterQueue: 'socialbook.moderation-dead-letter',
  topics: ['review.created', 'review.commented'],
  prefetch: 20,
};

export type ModerationResult = 'clean' | 'flagged' | 'duplicate' | 'skipped';

/**
 * Event chain: review.created / review.commented -> this worker ->
 * review.flagged -> feed-fanout (hides the review from timelines) and
 * search-indexer (drops it from search results).
 */
@Injectable()
export class ModerationWorker implements OnModuleInit, OnModuleDestroy {
  private stopped = false;

  constructor(
    private readonly queue: QueueService,
    @InjectModel(Flag.name) private readonly flags: Model<FlagDocument>,
  ) {}

  onModuleInit() {
    if (this.queue.configured) void this.queue.consumeForever(MODERATION_QUEUE, this.handleEvent.bind(this), () => this.stopped);
  }

  onModuleDestroy() {
    this.stopped = true;
  }

  async handleEvent(topic: EventTopic, id: string, payload: Record<string, unknown>): Promise<ModerationResult> {
    const source = topic === 'review.created' ? 'review' : 'comment';
    const text = String((source === 'review' ? payload.review : payload.message) ?? '');
    const reviewId = String((source === 'review' ? payload.id : payload.reviewId) ?? '');
    if (!text || !reviewId) {
      moderationVerdicts.inc({ source, verdict: 'skipped' });
      return 'skipped';
    }
    const reasons = checkText(text);
    if (!reasons.length) {
      moderationVerdicts.inc({ source, verdict: 'clean' });
      return 'clean';
    }
    const flag = {
      reviewId,
      ...(source === 'comment' ? { commentId: String(payload.commentId) } : {}),
      user: String(payload.user),
      source,
      reasons,
    };
    let duplicate = false;
    try {
      await this.flags.create({ sourceEventId: id, ...flag });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      duplicate = true; // already stored: publish again anyway, consumers are idempotent
    }
    // Same message id on a redelivery, so downstream deduplication still works.
    await this.queue.publishReviewFlagged({ ...flag, flagged_at: new Date().toISOString() }, `flag:${id}`);
    moderationVerdicts.inc({ source, verdict: duplicate ? 'duplicate' : 'flagged' });
    if (!duplicate) reasons.forEach((reason) => moderationReasons.inc({ reason }));
    return duplicate ? 'duplicate' : 'flagged';
  }

  recentFlags(limit = 50, user?: string) {
    return this.flags.find(user ? { user } : {}).sort({ createdAt: -1 }).limit(limit)
      .select({ _id: 0, sourceEventId: 0, __v: 0 }).lean().exec();
  }
}
