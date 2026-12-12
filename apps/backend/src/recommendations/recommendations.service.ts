import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ratingEvents, recommendationDuration } from '../metrics/app-metrics';
import { RatingRow, suggest } from './collaborative-filter';
import { Rating, RatingDocument } from './rating.schema';

export type RatingInput = {
  user: string;
  book: string;
  rating: number;
  genre?: string;
  ratedAt: Date;
};

/** Upper bound on rows loaded per request, so one reader cannot exhaust memory. */
const MAX_ROWS = 20_000;

@Injectable()
export class RecommendationsService {
  constructor(@InjectModel(Rating.name) private readonly ratings: Model<RatingDocument>) {}

  /**
   * Stores a rating; a newer rating of the same book replaces an older one.
   * Replaying the same event, or receiving an old one late, changes nothing.
   */
  async upsertRating(input: RatingInput): Promise<'stored' | 'stale'> {
    try {
      await this.ratings.updateOne(
        { user: input.user, book: input.book, ratedAt: { $lte: input.ratedAt } },
        { $set: { rating: input.rating, genre: input.genre, ratedAt: input.ratedAt } },
        { upsert: true },
      ).exec();
      ratingEvents.inc({ result: 'stored' });
      return 'stored';
    } catch (error) {
      // The filter missed because a newer rating exists, so the upsert tried to
      // insert a second (user, book) row and hit the unique index.
      if ((error as { code?: number }).code !== 11000) throw error;
      ratingEvents.inc({ result: 'stale' });
      return 'stale';
    }
  }

  count() {
    return this.ratings.estimatedDocumentCount().exec();
  }

  async suggestionsFor(user: string, limit = 10) {
    const stop = recommendationDuration.startTimer();
    try {
      const mine = await this.ratings.find({ user }).select('book').lean().exec();
      if (mine.length === 0) {
        stop({ outcome: 'popular' });
        return { strategy: 'popular', basedOn: { ratedBooks: 0, similarReaders: 0 }, suggestions: await this.popular(user, limit) };
      }

      // Everyone who rated at least one of my books is a candidate neighbour.
      const books = mine.map((r) => r.book);
      const candidates: string[] = await this.ratings.distinct('user', { book: { $in: books }, user: { $ne: user } }).exec();
      const rows = (await this.ratings
        .find({ user: { $in: [user, ...candidates.slice(0, 500)] } })
        .select('user book rating genre')
        .limit(MAX_ROWS)
        .lean()
        .exec()) as RatingRow[];

      const suggestions = suggest(user, rows, limit);
      if (suggestions.length === 0) {
        stop({ outcome: 'popular' });
        return {
          strategy: 'popular',
          basedOn: { ratedBooks: mine.length, similarReaders: 0 },
          suggestions: await this.popular(user, limit),
        };
      }
      stop({ outcome: 'collaborative' });
      return {
        strategy: 'collaborative',
        basedOn: { ratedBooks: mine.length, similarReaders: new Set(rows.map((r) => r.user)).size - 1 },
        suggestions,
      };
    } catch (error) {
      stop({ outcome: 'error' });
      throw error;
    }
  }

  /** Cold start: well-rated books the reader has not rated, most-rated first. */
  private async popular(user: string, limit: number) {
    const rated = await this.ratings.distinct('book', { user }).exec();
    const rows = await this.ratings.aggregate<{ _id: string; avg: number; count: number; genre?: string }>([
      { $match: { book: { $nin: rated } } },
      { $group: { _id: '$book', avg: { $avg: '$rating' }, count: { $sum: 1 }, genre: { $first: '$genre' } } },
      { $match: { avg: { $gte: 3.5 } } },
      { $sort: { count: -1, avg: -1, _id: 1 } },
      { $limit: limit },
    ]).exec();
    return rows.map((row) => ({
      book: row._id,
      genre: row.genre,
      predictedRating: Number(row.avg.toFixed(2)),
      supporters: row.count,
      reason: 'Popular with SocialBook readers',
    }));
  }
}
