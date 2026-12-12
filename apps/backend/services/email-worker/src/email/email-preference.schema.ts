import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/**
 * Consent record: a reader gets e-mail only after switching this on (opt-in).
 * No row, or enabled=false, means no e-mail.
 */
@Schema({ collection: 'email_preferences', timestamps: { createdAt: false, updatedAt: 'updated_at' } })
export class EmailPreference {
  @Prop({ required: true, unique: true })
  user!: string;

  @Prop({ required: true, default: false })
  enabled!: boolean;

  updated_at?: Date;
}

export type EmailPreferenceDocument = HydratedDocument<EmailPreference>;
export const EmailPreferenceSchema = SchemaFactory.createForClass(EmailPreference);
