import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** A thumbnail, keyed by a hash of the original URL. */
@Schema({ collection: 'thumbnails' })
export class Thumbnail {
  @Prop({ required: true, unique: true })
  hash!: string;

  @Prop({ required: true })
  sourceUrl!: string;

  @Prop({ required: true })
  data!: Buffer;

  @Prop({ required: true })
  originalBytes!: number;

  @Prop({ required: true })
  createdAt!: Date;
}

export type ThumbnailDocument = HydratedDocument<Thumbnail>;
export const ThumbnailSchema = SchemaFactory.createForClass(Thumbnail);
