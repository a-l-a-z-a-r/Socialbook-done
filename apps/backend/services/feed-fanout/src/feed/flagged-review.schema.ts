import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * Reviews moderation flagged. Kept so the order of review.created and
 * review.flagged does not matter: whichever arrives second still hides it.
 */
@Schema({ collection: 'flagged_reviews' })
export class FlaggedReview {
  @Prop({ required: true, unique: true })
  reviewId!: string;
}

export type FlaggedReviewDocument = HydratedDocument<FlaggedReview>;
export const FlaggedReviewSchema = SchemaFactory.createForClass(FlaggedReview);
