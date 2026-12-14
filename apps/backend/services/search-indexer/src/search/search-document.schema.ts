import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** One searchable review. Keyed by the review id, so re-indexing overwrites. */
@Schema({ collection: 'search_documents' })
export class SearchDocument {
  @Prop({ required: true, unique: true })
  reviewId!: string;

  @Prop({ required: true })
  user!: string;

  @Prop({ required: true })
  book!: string;

  @Prop()
  genre?: string;

  @Prop({ required: true })
  rating!: number;

  @Prop({ required: true })
  review!: string;

  @Prop({ required: true })
  createdAt!: Date;

  @Prop({ required: true })
  indexedAt!: Date;
}

export type SearchDocumentDoc = HydratedDocument<SearchDocument>;
export const SearchDocumentSchema = SchemaFactory.createForClass(SearchDocument);
// Book titles count most, then genre, then the review text.
SearchDocumentSchema.index(
  { book: 'text', genre: 'text', review: 'text' },
  { weights: { book: 10, genre: 4, review: 1 }, name: 'search_text' },
);
