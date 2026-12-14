import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * One line in one reader's timeline. Fan-out on write: a review by someone
 * with 50 followers becomes 50 documents, so reading a timeline is a single
 * indexed query with no joins and no calls to other services.
 */
@Schema({ collection: 'timeline_entries' })
export class TimelineEntry {
  /** Whose timeline this is. */
  @Prop({ required: true })
  owner!: string;

  /** Who did it. */
  @Prop({ required: true })
  actor!: string;

  @Prop({ required: true })
  kind!: 'review' | 'booklist';

  @Prop({ required: true })
  text!: string;

  @Prop()
  book?: string;

  @Prop()
  rating?: number;

  @Prop()
  reviewId?: string;

  @Prop()
  booklistId?: string;

  @Prop({ required: true })
  sourceEventId!: string;

  @Prop({ default: false })
  hidden!: boolean;

  @Prop({ required: true })
  createdAt!: Date;
}

export type TimelineEntryDocument = HydratedDocument<TimelineEntry>;
export const TimelineEntrySchema = SchemaFactory.createForClass(TimelineEntry);
// Redelivery of the same event must not duplicate lines.
TimelineEntrySchema.index({ owner: 1, sourceEventId: 1 }, { unique: true });
TimelineEntrySchema.index({ owner: 1, hidden: 1, createdAt: -1 });
TimelineEntrySchema.index({ reviewId: 1 });
