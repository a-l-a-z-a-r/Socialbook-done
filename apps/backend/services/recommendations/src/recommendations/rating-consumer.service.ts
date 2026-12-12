import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { EventTopic, QueueService } from '@socialbook/common/queue';
import { RecommendationsService } from './recommendations.service';

export const RECOMMENDATIONS_QUEUE = {
  queue: 'socialbook.recommendations',
  deadLetterQueue: 'socialbook.recommendations-dead-letter',
  topics: ['review.created' as EventTopic],
};

/**
 * Keeps the recommendations database in step with the reviews service:
 * - live: consumes review.created from its own RabbitMQ queue;
 * - once: on an empty database, pages through the reviews service's
 *   internal ratings endpoint so older reviews count too.
 */
@Injectable()
export class RatingConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RatingConsumer.name);
  private stopped = false;

  constructor(
    private readonly queue: QueueService,
    private readonly recommendations: RecommendationsService,
  ) {}

  onModuleInit() {
    if (this.queue.configured) void this.consume();
    void this.backfill();
  }

  onModuleDestroy() {
    this.stopped = true;
  }

  async handleEvent(_topic: EventTopic, _id: string, payload: Record<string, unknown>) {
    return this.recommendations.upsertRating({
      user: payload.user as string,
      book: payload.book as string,
      rating: Number(payload.rating),
      genre: typeof payload.genre === 'string' ? payload.genre : undefined,
      ratedAt: new Date(payload.created_at as string),
    });
  }

  async backfill(fetchImpl: typeof fetch = fetch) {
    const base = process.env.REVIEWS_SERVICE_URL;
    const key = process.env.INTERNAL_API_KEY;
    if (!base || !key) return 0;
    for (let attempt = 0; !this.stopped && attempt < 20; attempt++) {
      try {
        if ((await this.recommendations.count()) > 0) return 0;
        let imported = 0;
        let after: string | null = null;
        do {
          const url = new URL('/api/internal/ratings', base);
          if (after) url.searchParams.set('after', after);
          const response = await fetchImpl(url, {
            headers: { Authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) throw new Error(`Reviews service returned ${response.status}`);
          const page = (await response.json()) as { ratings: Record<string, unknown>[]; next: string | null };
          for (const row of page.ratings) {
            if (!row.user || !row.book || !row.rating) continue;
            await this.recommendations.upsertRating({
              user: String(row.user),
              book: String(row.book),
              rating: Number(row.rating),
              genre: typeof row.genre === 'string' ? row.genre : undefined,
              ratedAt: new Date((row.created_at as string) ?? 0),
            });
            imported++;
          }
          after = page.next;
        } while (after && !this.stopped);
        this.logger.log(`Backfilled ${imported} ratings from the reviews service`);
        return imported;
      } catch (error) {
        this.logger.warn(`Ratings backfill failed (${(error as Error).message}); retrying in 15 s`);
        await delay(15_000, undefined, { ref: false });
      }
    }
    return 0;
  }

  private async consume() {
    while (!this.stopped) {
      try {
        await this.queue.startConsumer(RECOMMENDATIONS_QUEUE, this.handleEvent.bind(this));
      } catch {
        this.logger.warn('Rating consumer is waiting for RabbitMQ');
      }
      if (!this.stopped) await delay(2000, undefined, { ref: false });
    }
  }
}
