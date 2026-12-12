import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

/** Delivery receipts are deleted automatically after 30 days (data minimisation). */
export const DELIVERY_RETENTION_SECONDS = 30 * 24 * 60 * 60;

/**
 * One row per e-mail sent, keyed by the RabbitMQ message id, so a redelivered
 * message is recognised and not e-mailed twice. Stores no address and no text.
 */
@Schema({ collection: 'email_deliveries' })
export class EmailDelivery {
  @Prop({ required: true, unique: true })
  sourceEventId!: string;

  @Prop({ required: true })
  user!: string;

  @Prop({ required: true })
  type!: string;

  @Prop({ required: true, default: () => new Date() })
  sentAt!: Date;
}

export type EmailDeliveryDocument = HydratedDocument<EmailDelivery>;
export const EmailDeliverySchema = SchemaFactory.createForClass(EmailDelivery);
EmailDeliverySchema.index({ sentAt: 1 }, { expireAfterSeconds: DELIVERY_RETENTION_SECONDS });
