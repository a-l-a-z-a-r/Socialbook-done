import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * The recommendations service's own copy of "who rated what". It is built from
 * review.created events (and a one-time backfill from the reviews service), so
 * this service never reads another service's database.
 */
@Schema({ collection: 'ratings' })
export class Rating {
  @Prop({ required: true })
  user!: string;

  @Prop({ required: true })
  book!: string;

  @Prop()
  genre?: string;

  @Prop({ required: true, min: 1, max: 5 })
  rating!: number;

  /** When the reader rated the book; a newer rating replaces an older one. */
  @Prop({ required: true })
  ratedAt!: Date;
}

export type RatingDocument = HydratedDocument<Rating>;
export const RatingSchema = SchemaFactory.createForClass(Rating);
// One rating per reader and book. Also makes event handling idempotent.
RatingSchema.index({ user: 1, book: 1 }, { unique: true });
// "Who else rated this book?" is the first query of every recommendation.
RatingSchema.index({ book: 1 });
