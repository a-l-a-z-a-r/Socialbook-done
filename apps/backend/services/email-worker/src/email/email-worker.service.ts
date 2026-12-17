import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { setTimeout as delay } from 'node:timers/promises';
import { KeycloakAdminService } from '@socialbook/common';
import { ConsumerQueue, EventTopic, QueueService } from '@socialbook/common/queue';
import { emailsTotal } from '../metrics';
import { EmailDelivery, EmailDeliveryDocument } from './email-delivery.schema';
import { EmailPreferencesService } from './email-preferences.service';
import { buildDigestEmail, buildNotificationEmail, DigestEmail } from './email-templates';
import { MailerService } from './mailer.service';

export const EMAIL_QUEUE: ConsumerQueue = {
  queue: 'socialbook.email-delivery',
  deadLetterQueue: 'socialbook.email-dead-letter',
  topics: ['review.commented', 'booklist.updated', 'digest.weekly'],
  // An e-mail about a comment from yesterday is noise: drop it after 24 h.
  messageTtlMs: 24 * 60 * 60 * 1000,
  // SMTP is slow; handle a few at a time.
  prefetch: 5,
};

export type EmailResult = 'sent' | 'duplicate' | 'opted_out' | 'no_email' | 'no_target';

/**
 * The e-mail worker. It gets its own copy of every notification event from
 * RabbitMQ (separate queue from the in-app notifications service), so it can
 * crash, lag or be redeployed without affecting in-app notifications.
 *
 * Flow per event: already sent? -> reader opted in? -> look up the address in
 * Keycloak -> send over SMTP -> record the receipt -> ack.
 * Any thrown error makes QueueService retry once, then dead-letter.
 */
@Injectable()
export class EmailWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailWorker.name);
  private stopped = false;

  constructor(
    private readonly queue: QueueService,
    private readonly mailer: MailerService,
    private readonly preferences: EmailPreferencesService,
    private readonly keycloak: KeycloakAdminService,
    @InjectModel(EmailDelivery.name) private readonly deliveries: Model<EmailDeliveryDocument>,
  ) {}

  get running() {
    return this.queue.configured && this.mailer.configured;
  }

  onModuleInit() {
    if (!this.mailer.configured) {
      // Do not even create the queue: nothing piles up until SMTP is set.
      this.logger.warn('SMTP is not configured (SMTP_HOST, MAIL_FROM); e-mail delivery is off');
      return;
    }
    if (this.queue.configured) void this.consume();
  }

  onModuleDestroy() {
    this.stopped = true;
  }

  async handleEvent(topic: EventTopic, id: string, payload: Record<string, unknown>): Promise<EmailResult> {
    const type = topic;
    const target = typeof payload.targetUser === 'string' ? payload.targetUser : '';
    try {
      const result = await this.deliver(type, id, target, payload);
      emailsTotal.inc({ type, result });
      return result;
    } catch (error) {
      emailsTotal.inc({ type, result: 'error' });
      throw error;
    }
  }

  private async deliver(type: EventTopic, id: string, target: string, payload: Record<string, unknown>): Promise<EmailResult> {
    if (!target) return 'no_target';
    if (await this.deliveries.exists({ sourceEventId: id })) return 'duplicate';
    if (!(await this.preferences.isEnabled(target))) return 'opted_out';

    // The event carries only the username (privacy: no addresses on the bus).
    const account = await this.keycloak.findUserByUsername(target);
    const address = typeof account?.email === 'string' ? account.email : '';
    if (!address) return 'no_email';

    const appUrl = (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, '');
    if (type === 'digest.weekly') {
      await this.mailer.send(address, buildDigestEmail({
        weekStart: String(payload.weekStart),
        reviewCount: Number(payload.reviewCount),
        topBooks: (payload.topBooks ?? []) as DigestEmail['topBooks'],
        link: appUrl,
      }));
    } else {
      const actor = String((type === 'review.commented' ? payload.user : payload.ownerId) ?? 'Someone');
      const message = type === 'review.commented'
        ? (payload.parentCommentId ? 'replied to your comment' : 'commented on your review')
        : String(payload.message ?? 'updated a booklist');
      await this.mailer.send(address, buildNotificationEmail({
        type: type as 'review.commented' | 'booklist.updated',
        actor,
        message,
        link: type === 'review.commented' && payload.reviewId
          ? `${appUrl}/review/${encodeURIComponent(String(payload.reviewId))}`
          : `${appUrl}/notifications`,
      }));
    }

    // At-least-once: if we crash between send and this insert, the message is
    // redelivered and the reader may get the same e-mail twice. The opposite
    // order would risk never sending it. A duplicate is the lesser evil.
    try {
      await this.deliveries.create({ sourceEventId: id, user: target, type });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    return 'sent';
  }

  private async consume() {
    while (!this.stopped) {
      try {
        await this.queue.startConsumer(EMAIL_QUEUE, this.handleEvent.bind(this));
      } catch {
        this.logger.warn('E-mail worker is waiting for RabbitMQ');
      }
      if (!this.stopped) await delay(2000, undefined, { ref: false });
    }
  }
}
