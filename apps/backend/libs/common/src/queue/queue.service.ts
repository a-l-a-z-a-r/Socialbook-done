import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import amqplib = require('amqplib');
import { Channel, Connection, ConsumeMessage } from 'amqplib';
import { randomUUID } from 'node:crypto';
import { validateAgainstSchema } from '../schema/schema-validator';

const exchange = 'socialbook.events';
const notificationsQueue = 'socialbook.notification-delivery';
const schemas = {
  'review.created': 'events/review-created.schema.json',
  'review.commented': 'events/review-commented.schema.json',
  'booklist.updated': 'events/booklist-updated.schema.json',
  'import.requested': 'events/import-requested.schema.json',
} as const;

export type EventTopic = keyof typeof schemas;

export type EventHandler = (
  topic: EventTopic, id: string, payload: Record<string, unknown>,
) => Promise<unknown>;

/** A service-owned queue: each consumer gets its own copy of the events it binds. */
export type ConsumerQueue = {
  queue: string;
  deadLetterQueue: string;
  topics: EventTopic[];
  /** Messages older than this are dead-lettered unread (stale e-mails are pointless). */
  messageTtlMs?: number;
  prefetch?: number;
};

@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly url = process.env.RABBITMQ_URL;
  private connection?: Connection;
  private channel?: Channel;
  private connecting?: Promise<Channel>;
  private stopped = false;

  get configured() {
    return Boolean(this.url);
  }

  async onModuleDestroy() {
    this.stopped = true;
    await this.connection?.close().catch(() => undefined);
  }

  publishReviewCreated(payload: Record<string, unknown>) {
    return this.publish('review.created', payload);
  }

  publishReviewCommented(payload: Record<string, unknown>, id: string) {
    return this.publish('review.commented', payload, id);
  }

  publishBooklistUpdated(payload: Record<string, unknown>) {
    return this.publish('booklist.updated', payload);
  }

  enqueueImport(payload: Record<string, unknown>) {
    return this.publish('import.requested', payload);
  }

  async startNotificationConsumer(handler: EventHandler) {
    const channel = await this.getChannel();
    await channel.prefetch(10);
    await channel.consume(notificationsQueue, (message: ConsumeMessage | null) => {
      if (message) void this.handleMessage(channel, message, handler, ['review.commented', 'booklist.updated']);
    });
    return new Promise<void>((resolve) => channel.once('close', resolve));
  }

  /**
   * Declares a durable queue (plus its dead-letter queue), binds it to the
   * given topics on the shared exchange and consumes it until the channel
   * closes. Used by the recommendations service and the e-mail worker.
   */
  async startConsumer(options: ConsumerQueue, handler: EventHandler) {
    const channel = await this.getChannel();
    await channel.assertQueue(options.deadLetterQueue, { durable: true });
    await channel.assertQueue(options.queue, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': options.deadLetterQueue,
        ...(options.messageTtlMs ? { 'x-message-ttl': options.messageTtlMs } : {}),
      },
    });
    for (const topic of options.topics) {
      await channel.bindQueue(options.queue, exchange, topic);
    }
    await channel.prefetch(options.prefetch ?? 10);
    await channel.consume(options.queue, (message: ConsumeMessage | null) => {
      if (message) void this.handleMessage(channel, message, handler, options.topics);
    });
    return new Promise<void>((resolve) => channel.once('close', resolve));
  }

  private async publish(topic: EventTopic, payload: Record<string, unknown>, id: string = randomUUID()) {
    if (!this.configured) return false;
    const validation = validateAgainstSchema(schemas[topic], payload);
    if (!validation.valid) {
      this.logger.warn('Invalid event for ' + topic);
      return false;
    }

    const channel = await this.getChannel();
    await new Promise<void>((resolve, reject) => {
      channel.publish(exchange, topic, Buffer.from(JSON.stringify(payload)), {
        persistent: true,
        contentType: 'application/json',
        messageId: id,
      }, (error: Error | null) => error ? reject(error) : resolve());
    });
    return true;
  }

  private async getChannel(): Promise<Channel> {
    if (this.stopped || !this.url) throw new Error('RabbitMQ is unavailable');
    if (this.channel) return this.channel;
    this.connecting ??= this.connect(this.url).finally(() => { this.connecting = undefined; });
    return this.connecting;
  }

  private async connect(url: string): Promise<Channel> {
    // Limit the time a producer waits on an unavailable broker.
    const connection: Connection = await amqplib.connect(url, { timeout: 5000 });
    this.connection = connection;
    connection.on('error', () => this.logger.warn('RabbitMQ connection error'));
    try {
      const channel: Channel = await connection.createConfirmChannel();
      channel.on('error', () => this.logger.warn('RabbitMQ channel error'));
      channel.once('close', () => {
        if (this.channel === channel) this.channel = undefined;
        void connection.close().catch(() => undefined);
      });
      await channel.assertExchange(exchange, 'topic', { durable: true });
      await channel.assertQueue('socialbook.notification-dead-letter', { durable: true });
      await channel.assertQueue(notificationsQueue, {
        durable: true,
        arguments: { 'x-dead-letter-exchange': '', 'x-dead-letter-routing-key': 'socialbook.notification-dead-letter' },
      });
      await channel.bindQueue(notificationsQueue, exchange, 'review.commented');
      await channel.bindQueue(notificationsQueue, exchange, 'booklist.updated');
      await channel.assertQueue('socialbook.imports', { durable: true });
      await channel.bindQueue('socialbook.imports', exchange, 'import.requested');
      if (this.stopped) throw new Error('Queue service is stopping');
      this.channel = channel;
      return channel;
    } catch (error) {
      await connection.close().catch(() => undefined);
      throw error;
    }
  }

  private async handleMessage(
    channel: Channel, message: ConsumeMessage, handler: EventHandler, topics: EventTopic[],
  ) {
    const topic = message.fields.routingKey as EventTopic;
    const id = message.properties.messageId;
    let payload: Record<string, unknown>;
    try {
      if (!topics.includes(topic)) throw new Error('Unexpected topic');
      payload = JSON.parse(message.content.toString());
      if (!id || !validateAgainstSchema(schemas[topic], payload).valid) throw new Error('Invalid event');
    } catch {
      this.logger.warn('Dead-lettering invalid notification event');
      if (this.channel === channel) channel.nack(message, false, false);
      return;
    }
    try {
      await handler(topic, id, payload);
      if (this.channel === channel) channel.ack(message);
    } catch {
      // Retry once (transient DB hiccup); a message that fails again is
      // dead-lettered instead of looping forever.
      const retry = !message.fields.redelivered;
      this.logger.warn(retry ? 'Notification write failed; retrying once' : 'Notification write failed again; dead-lettering');
      if (retry) await new Promise((resolve) => setTimeout(resolve, 2000));
      if (this.channel === channel) channel.nack(message, false, retry);
    }
  }
}
