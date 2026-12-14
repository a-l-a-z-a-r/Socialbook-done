import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** This service's own copy of "who reviewed what, which week". */
@Schema({ collection: 'weekly_reviews' })
export class WeeklyReview {
  @Prop({ required: true, unique: true })
  sourceEventId!: string;

  /** Monday (UTC) of the week the review was written, YYYY-MM-DD. */
  @Prop({ required: true })
  weekStart!: string;

  @Prop({ required: true })
  user!: string;

  @Prop({ required: true })
  book!: string;

  @Prop({ required: true })
  rating!: number;
}

export type WeeklyReviewDocument = HydratedDocument<WeeklyReview>;
export const WeeklyReviewSchema = SchemaFactory.createForClass(WeeklyReview);
WeeklyReviewSchema.index({ weekStart: 1 });

/** One per week: a second replica or a restart never sends the week twice. */
@Schema({ collection: 'digest_runs' })
export class DigestRun {
  @Prop({ required: true, unique: true })
  weekStart!: string;

  @Prop({ required: true })
  recipients!: number;

  @Prop({ required: true })
  ranAt!: Date;
}

export type DigestRunDocument = HydratedDocument<DigestRun>;
export const DigestRunSchema = SchemaFactory.createForClass(DigestRun);
