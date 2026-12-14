import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ConsumerQueue, EventTopic, QueueService } from '@socialbook/common/queue';
import { digestRuns, digestsPublished, lastRun, tallied } from '../metrics';
import { DigestRun, DigestRunDocument, WeeklyReview, WeeklyReviewDocument } from './schemas';
import { nextMondayAt, previousWeekStart, weekStartOf } from './week';

export const DIGEST_QUEUE: ConsumerQueue = {
  queue: 'socialbook.digest-tally',
  deadLetterQueue: 'socialbook.digest-tally-dead-letter',
  topics: ['review.created'],
  prefetch: 20,
};

export type RunResult = { result: 'sent' | 'already_sent' | 'no_activity'; weekStart: string; recipients: number };

/**
 * Two halves:
 * 1. a consumer that counts review.created events per week (its own copy);
 * 2. a timer that, every Monday 08:00 UTC, publishes one digest.weekly per
 *    reader active in the last four weeks. The e-mail worker sends them, so a
 *    run produces a burst on socialbook.email-delivery that drains over time.
 * DIGEST_EVERY_MINUTES (demo only) runs it on a short interval instead.
 */
@Injectable()
export class DigestService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DigestService.name);
  private stopped = false;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly queue: QueueService,
    @InjectModel(WeeklyReview.name) private readonly reviews: Model<WeeklyReviewDocument>,
    @InjectModel(DigestRun.name) private readonly runs: Model<DigestRunDocument>,
  ) {}

  onModuleInit() {
    if (!this.queue.configured) return;
    void this.queue.consumeForever(DIGEST_QUEUE, this.handleEvent.bind(this), () => this.stopped);
    this.schedule();
  }

  onModuleDestroy() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  async handleEvent(_topic: EventTopic, id: string, payload: Record<string, unknown>) {
    const written = new Date(String(payload.created_at));
    try {
      await this.reviews.create({
        sourceEventId: id,
        weekStart: weekStartOf(Number.isNaN(written.getTime()) ? new Date() : written),
        user: String(payload.user),
        book: String(payload.book),
        rating: Number(payload.rating),
      });
      tallied.inc();
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }

  /**
   * Builds and publishes the digest for the week before `now`, or for the
   * week in progress when `currentWeek` is set (demos: last week may be empty).
   */
  async run(now = new Date(), trigger: 'schedule' | 'manual' = 'schedule', force = false, currentWeek = false): Promise<RunResult> {
    const weekStart = currentWeek ? weekStartOf(now) : previousWeekStart(now);
    try {
      const outcome = await this.publishWeek(weekStart, now, force);
      digestRuns.inc({ result: outcome.result, trigger });
      return outcome;
    } catch (error) {
      digestRuns.inc({ result: 'error', trigger });
      throw error;
    }
  }

  private async publishWeek(weekStart: string, now: Date, force: boolean): Promise<RunResult> {
    if (!force && (await this.runs.exists({ weekStart }))) return { result: 'already_sent', weekStart, recipients: 0 };
    const [reviewCount, top] = await Promise.all([
      this.reviews.countDocuments({ weekStart }).exec(),
      this.reviews.aggregate<{ _id: string; reviews: number; averageRating: number }>([
        { $match: { weekStart } },
        { $group: { _id: '$book', reviews: { $sum: 1 }, averageRating: { $avg: '$rating' } } },
        { $sort: { reviews: -1, averageRating: -1, _id: 1 } },
        { $limit: 5 },
      ]).exec(),
    ]);
    if (!reviewCount) return { result: 'no_activity', weekStart, recipients: 0 };

    const since = new Date(weekStart + 'T00:00:00Z');
    since.setUTCDate(since.getUTCDate() - 21);
    const recipients = await this.reviews.distinct('user', { weekStart: { $gte: since.toISOString().slice(0, 10) } }).exec() as string[];
    const topBooks = top.map((row) => ({
      book: row._id, reviews: row.reviews, averageRating: Math.round(row.averageRating * 10) / 10,
    }));
    for (const targetUser of recipients) {
      // Deterministic id: the e-mail worker drops a second copy of the same week.
      await this.queue.publishWeeklyDigest({ targetUser, weekStart, reviewCount, topBooks }, `digest:${weekStart}:${targetUser}`);
      digestsPublished.inc();
    }
    await this.runs.updateOne({ weekStart }, { $set: { recipients: recipients.length, ranAt: now } }, { upsert: true }).exec();
    lastRun.set(Math.floor(now.getTime() / 1000));
    this.logger.log(`Published the ${weekStart} digest to ${recipients.length} readers`);
    return { result: 'sent', weekStart, recipients: recipients.length };
  }

  private schedule() {
    if (this.stopped) return;
    const everyMinutes = Number(process.env.DIGEST_EVERY_MINUTES);
    const now = new Date();
    const wait = everyMinutes > 0 ? everyMinutes * 60_000 : nextMondayAt(now).getTime() - now.getTime();
    this.timer = setTimeout(async () => {
      try {
        // Demo mode: this week's digest, re-sent each time, so there is always a burst to watch.
        await this.run(new Date(), 'schedule', everyMinutes > 0, everyMinutes > 0);
      } catch (error) {
        this.logger.warn(`Digest run failed: ${(error as Error).message}`);
      }
      this.schedule();
    }, wait);
    this.timer.unref?.();
  }
}
