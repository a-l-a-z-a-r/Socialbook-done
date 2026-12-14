import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** A review or comment the rules flagged. One per source event (idempotent). */
@Schema({ collection: 'flags', timestamps: true })
export class Flag {
  @Prop({ required: true, unique: true })
  sourceEventId!: string;

  @Prop({ required: true })
  reviewId!: string;

  @Prop()
  commentId?: string;

  @Prop({ required: true })
  user!: string;

  @Prop({ required: true })
  source!: 'review' | 'comment';

  @Prop({ type: [String], required: true })
  reasons!: string[];
}

export type FlagDocument = HydratedDocument<Flag>;
export const FlagSchema = SchemaFactory.createForClass(Flag);
FlagSchema.index({ createdAt: -1 });
