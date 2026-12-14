import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import amqplib = require('amqplib');
import { Channel, Connection, ConsumeMessage } from 'amqplib';
import { randomUUID } from 'node:crypto';
import { validateAgainstSchema } from '../schema/schema-validator';
import { eventsPublished, messageAgeSeconds, messageHandleSeconds, messagesHandled } from './queue-metrics';

const exchange = 'socialbook.events';
const notificationsQueue = 'socialbook.notification-delivery';
const schemas = {
  'review.created': 'events/review-created.schema.json',
  'review.commented': 'events/review-commented.schema.json',
  'booklist.updated': 'events/booklist-updated.schema.json',
  'import.requested': 'events/import-requested.schema.json',
  'review.flagged': 'events/review-flagged.schema.json',
  'digest.weekly': 'events/digest-weekly.schema.json',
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
  /** Wait before a failed message is requeued for its one retry. Default 2 s. */
  retryDelayMs?: number;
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

  publishReviewFlagged(payload: Record<string, unknown>, id: string) {
    return this.publish('review.flagged', payload, id);
  }

  /** The id is deterministic (week + reader) so a re-run never e-mails twice. */
  publishWeeklyDigest(payload: Record<string, unknown>, id: string) {
    return this.publish('digest.weekly', payload, id);
  }

  async startNotificationConsumer(handler: EventHandler) {
    const channel = await this.getChannel();
    await channel.prefetch(10);
    await channel.consume(notificationsQueue, (message: ConsumeMessage | null) => {
      if (message) void this.handleMessage(channel, message, handler, {
        queue: notificationsQueue, deadLetterQueue: 'socialbook.notification-dead-letter',
        topics: ['review.commented', 'booklist.updated'],
      });
    });
    return new Promise<void>((resolve) => channel.once('close', resolve));
  }

  /**
   * Declares a durable queue (plus its dead-letter queue), binds it to the
   * given topics on the shared exchange and consumes it until the channel
   * closes. Used by every service that consumes events except notifications.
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
      if (message) void this.handleMessage(channel, message, handler, options);
    });
    return new Promise<void>((resolve) => channel.once('close', resolve));
  }

  /**
   * Keeps a consumer running for the life of the service: consumes until the
   * channel closes, then reconnects every 2 s until RabbitMQ is back.
   */
  async consumeForever(options: ConsumerQueue, handler: EventHandler, stopped: () => boolean) {
    while (!stopped() && !this.stopped) {
      try {
        await this.startConsumer(options, handler);
      } catch {
        this.logger.warn(`Consumer for ${options.queue} is waiting for RabbitMQ`);
      }
      if (!stopped() && !this.stopped) await new Promise((resolve) => setTimeout(resolve, 2000).unref?.());
    }
  }

  private async publish(topic: EventTopic, payload: Record<string, unknown>, id: string = randomUUID()) {
    if (!this.configured) return false;
    const validation = validateAgainstSchema(schemas[topic], payload);
    if (!validation.valid) {
      this.logger.warn('Invalid event for ' + topic);
      eventsPublished.inc({ topic, result: 'invalid' });
      return false;
    }

    try {
      const channel = await this.getChannel();
      await new Promise<void>((resolve, reject) => {
        channel.publish(exchange, topic, Buffer.from(JSON.stringify(payload)), {
          persistent: true,
          contentType: 'application/json',
          messageId: id,
          // Lets consumers measure how long the message waited in the queue.
          timestamp: Date.now(),
        }, (error: Error | null) => error ? reject(error) : resolve());
      });
    } catch (error) {
      eventsPublished.inc({ topic, result: 'error' });
      throw error;
    }
    eventsPublished.inc({ topic, result: 'ok' });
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
      // import.requested is consumed by the import-worker, which declares its
      // own queue (socialbook.import-jobs, with a dead-letter queue).
      if (this.stopped) throw new Error('Queue service is stopping');
      this.channel = channel;
      return channel;
    } catch (error) {
      await connection.close().catch(() => undefined);
      throw error;
    }
  }

  private async handleMessage(
    channel: Channel, message: ConsumeMessage, handler: EventHandler, options: ConsumerQueue,
  ) {
    const topic = message.fields.routingKey as EventTopic;
    const id = message.properties.messageId;
    const queue = options.queue;
    const published = Number(message.properties.timestamp);
    if (published > 0) messageAgeSeconds.observe({ queue, topic }, Math.max(0, Date.now() - published) / 1000);
    let payload: Record<string, unknown>;
    try {
      if (!options.topics.includes(topic)) throw new Error('Unexpected topic');
      payload = JSON.parse(message.content.toString());
      if (!id || !validateAgainstSchema(schemas[topic], payload).valid) throw new Error('Invalid event');
    } catch {
      this.logger.warn(`Dead-lettering an invalid ${topic} event from ${queue}`);
      messagesHandled.inc({ queue, topic, result: 'invalid' });
      if (this.channel === channel) channel.nack(message, false, false);
      return;
    }
    const stopTimer = messageHandleSeconds.startTimer({ queue, topic });
    try {
      await handler(topic, id, payload);
      stopTimer();
      messagesHandled.inc({ queue, topic, result: 'acked' });
      if (this.channel === channel) channel.ack(message);
    } catch {
      stopTimer();
      // Retry once (transient DB or network hiccup); a message that fails
      // again is dead-lettered instead of looping forever.
      const retry = !message.fields.redelivered;
      this.logger.warn(retry
        ? `Handling ${topic} from ${queue} failed; retrying once`
        : `Handling ${topic} from ${queue} failed again; dead-lettering`);
      messagesHandled.inc({ queue, topic, result: retry ? 'retried' : 'dead_lettered' });
      if (retry) await new Promise((resolve) => setTimeout(resolve, options.retryDelayMs ?? 2000));
      if (this.channel === channel) channel.nack(message, false, retry);
    }
  }
}
