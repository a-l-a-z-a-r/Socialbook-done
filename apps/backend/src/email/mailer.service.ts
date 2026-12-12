import { Injectable, Logger } from '@nestjs/common';
import nodemailer = require('nodemailer');
import { smtpDuration } from '../metrics/app-metrics';
import { EmailContent } from './email-templates';

/**
 * Thin wrapper around an SMTP connection. For Gmail:
 *   SMTP_HOST=smtp.gmail.com  SMTP_PORT=465  SMTP_SECURE=true
 *   SMTP_USER=<your gmail address>  SMTP_PASS=<a Google "App password">
 * Locally, compose points it at Mailpit, which catches every message.
 */
@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);
  private transport?: nodemailer.Transporter;

  get configured() {
    return Boolean(process.env.SMTP_HOST && process.env.MAIL_FROM);
  }

  private getTransport() {
    this.transport ??= nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      // true = TLS from the first byte (port 465); false = STARTTLS upgrade (587).
      secure: process.env.SMTP_SECURE === 'true',
      // Never fall back to plain text when the server offers TLS.
      requireTLS: process.env.SMTP_REQUIRE_TLS !== 'false',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      connectionTimeout: 10_000,
      socketTimeout: 20_000,
    });
    return this.transport;
  }

  async send(to: string, content: EmailContent) {
    const stop = smtpDuration.startTimer();
    try {
      await this.getTransport().sendMail({
        from: process.env.MAIL_FROM,
        to,
        subject: content.subject,
        text: content.text,
        html: content.html,
      });
    } finally {
      stop();
    }
    this.logger.log('Notification e-mail sent');
  }
}
