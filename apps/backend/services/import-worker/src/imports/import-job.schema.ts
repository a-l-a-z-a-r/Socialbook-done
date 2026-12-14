import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type ImportJobStatus = 'imported' | 'empty' | 'rejected';

/** One finished import.requested event: the receipt that makes redelivery harmless. */
@Schema({ collection: 'import_jobs', timestamps: true })
export class ImportJob {
  @Prop({ required: true, unique: true })
  sourceEventId!: string;

  @Prop({ required: true })
  query!: string;

  @Prop()
  source?: string;

  @Prop({ required: true })
  status!: ImportJobStatus;

  @Prop({ default: 0 })
  books!: number;

  @Prop({ default: 0 })
  durationMs!: number;
}

export type ImportJobDocument = HydratedDocument<ImportJob>;
export const ImportJobSchema = SchemaFactory.createForClass(ImportJob);
ImportJobSchema.index({ createdAt: -1 });
