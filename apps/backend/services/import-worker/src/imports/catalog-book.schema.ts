import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** A book the import worker brought in from Open Library. */
@Schema({ collection: 'catalog_books', timestamps: true })
export class CatalogBook {
  /** Open Library work key, e.g. /works/OL45804W. */
  @Prop({ required: true, unique: true })
  key!: string;

  @Prop({ required: true })
  title!: string;

  @Prop({ type: [String], default: [] })
  authors!: string[];

  @Prop()
  firstPublishYear?: number;

  @Prop()
  coverUrl?: string;
}

export type CatalogBookDocument = HydratedDocument<CatalogBook>;
export const CatalogBookSchema = SchemaFactory.createForClass(CatalogBook);
CatalogBookSchema.index({ title: 'text', authors: 'text' });
