import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ConsumerQueue, EventTopic, QueueService } from '@socialbook/common/queue';
import { fanoutLagSeconds, fanoutRecipients, hiddenEntries, timelineEntries } from '../metrics';
import { FlaggedReview, FlaggedReviewDocument } from './flagged-review.schema';
import { FollowersClient } from './followers.client';
import { TimelineEntry, TimelineEntryDocument } from './timeline-entry.schema';

export const FANOUT_QUEUE: ConsumerQueue = {
  queue: 'socialbook.feed-fanout',
  deadLetterQueue: 'socialbook.feed-fanout-dead-letter',
  topics: ['review.created', 'booklist.updated', 'review.flagged'],
  prefetch: 10,
};

type Entry = Omit<TimelineEntry, 'hidden'>;

@Injectable()
export class FanoutService implements OnModuleInit, OnModuleDestroy {
  private stopped = false;

  constructor(
    private readonly queue: QueueService,
    private readonly followers: FollowersClient,
    @InjectModel(TimelineEntry.name) private readonly entries: Model<TimelineEntryDocument>,
    @InjectModel(FlaggedReview.name) private readonly flagged: Model<FlaggedReviewDocument>,
  ) {}

  onModuleInit() {
    if (this.queue.configured) void this.queue.consumeForever(FANOUT_QUEUE, this.handleEvent.bind(this), () => this.stopped);
  }

  onModuleDestroy() {
    this.stopped = true;
  }

  /** Returns how many timelines were written to (or hidden, for review.flagged). */
  async handleEvent(topic: EventTopic, id: string, payload: Record<string, unknown>): Promise<number> {
    if (topic === 'review.flagged') {
      // A flagged comment does not hide the review it was written under.
      return payload.source === 'review' ? this.hide(String(payload.reviewId)) : 0;
    }
    if (topic === 'booklist.updated') {
      // booklists already sends one event per follower: one write each.
      return this.write('booklist', [String(payload.targetUser)], {
        actor: String(payload.ownerId), kind: 'booklist', text: String(payload.message),
        booklistId: String(payload.booklistId), sourceEventId: id, createdAt: new Date(),
      });
    }
    const author = String(payload.user);
    const createdAt = new Date(String(payload.created_at));
    const owners = [author, ...(await this.followers.followersOf(author)).filter((name) => name !== author)];
    const written = await this.write('review', owners, {
      actor: author, kind: 'review', text: `rated ${payload.book} ${payload.rating}/5`,
      book: String(payload.book), rating: Number(payload.rating),
      reviewId: typeof payload.id === 'string' ? payload.id : undefined, sourceEventId: id, createdAt,
    });
    if (!Number.isNaN(createdAt.getTime())) fanoutLagSeconds.observe(Math.max(0, Date.now() - createdAt.getTime()) / 1000);
    // Write first, then check: if review.flagged was handled in between (or
    // before), the review is hidden either here or by hide() below.
    if (typeof payload.id === 'string' && (await this.flagged.exists({ reviewId: payload.id }))) await this.hide(payload.id, false);
    return written;
  }

  timeline(owner: string, limit = 30) {
    return this.entries.find({ owner, hidden: false }).sort({ createdAt: -1 }).limit(limit)
      .select({ _id: 0, owner: 0, sourceEventId: 0, hidden: 0, __v: 0 }).lean().exec();
  }

  private async write(kind: Entry['kind'], owners: string[], entry: Omit<Entry, 'owner'>) {
    fanoutRecipients.observe({ kind }, owners.length);
    try {
      await this.entries.insertMany(owners.map((owner) => ({ ...entry, owner })), { ordered: false });
    } catch (error) {
      // Some lines already exist (a redelivery): the rest were written.
      const writeErrors = (error as { writeErrors?: { code?: number; err?: { code?: number } }[]; code?: number });
      const codes = writeErrors.writeErrors?.map((item) => item.code ?? item.err?.code) ?? [writeErrors.code];
      if (!codes.every((code) => code === 11000)) throw error;
    }
    timelineEntries.inc({ kind }, owners.length);
    return owners.length;
  }

  private async hide(reviewId: string, record = true) {
    if (record) await this.flagged.updateOne({ reviewId }, { $set: { reviewId } }, { upsert: true }).exec();
    const result = await this.entries.updateMany({ reviewId, hidden: false }, { $set: { hidden: true } }).exec();
    hiddenEntries.inc(result.modifiedCount ?? 0);
    return result.modifiedCount ?? 0;
  }
}
