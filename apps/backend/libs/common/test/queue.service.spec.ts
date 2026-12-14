import { EventEmitter } from 'node:events';
import amqplib = require('amqplib');
import { QueueService } from '../src/queue/queue.service';
import { appMetricsRegistry } from '../src/metrics/registry';

jest.mock('amqplib', () => ({ connect: jest.fn() }));

describe('QueueService', () => {
  const id = 'f1c2a3b4c5d6e7f8a9b0c1d2';
  const payload = { commentId: id, reviewId: 'review', user: 'reader', targetUser: 'author' };
  const originalUrl = process.env.RABBITMQ_URL;

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.RABBITMQ_URL;
    else process.env.RABBITMQ_URL = originalUrl;
    jest.clearAllMocks();
  });

  it('uses a stable message identifier, acknowledges only after delivery and dead-letters invalid input', async () => {
    process.env.RABBITMQ_URL = 'amqp://local-test';
    const channel = Object.assign(new EventEmitter(), {
      assertExchange: jest.fn(),
      assertQueue: jest.fn(),
      bindQueue: jest.fn(),
      prefetch: jest.fn(),
      consume: jest.fn(),
      publish: jest.fn((_exchange, _topic, _body, _options, confirm) => confirm(null)),
      ack: jest.fn(),
      nack: jest.fn(),
    });
    const connection = Object.assign(new EventEmitter(), {
      createConfirmChannel: jest.fn().mockResolvedValue(channel),
      close: jest.fn().mockResolvedValue(undefined),
    });
    (amqplib.connect as jest.Mock).mockResolvedValue(connection);

    const queue = new QueueService();
    await expect(queue.publishReviewCommented(payload, id)).resolves.toBe(true);
    await expect(queue.publishReviewCommented({}, id)).resolves.toBe(false);
    expect(channel.publish).toHaveBeenCalledWith('socialbook.events', 'review.commented', expect.any(Buffer),
      expect.objectContaining({ persistent: true, messageId: id }), expect.any(Function));

    let finishWrite!: () => void;
    const handle = jest.fn().mockImplementation(() => new Promise<void>((resolve) => { finishWrite = resolve; }));
    const consumer = queue.startNotificationConsumer(handle);
    await new Promise((resolve) => setImmediate(resolve));
    const receive = channel.consume.mock.calls[0][1] as (message: unknown) => void;
    receive(null);
    const message = {
      fields: { routingKey: 'review.commented' },
      properties: { messageId: id },
      content: Buffer.from(JSON.stringify(payload)),
    };
    receive(message);
    expect(handle).toHaveBeenCalledWith('review.commented', id, payload);
    expect(channel.ack).not.toHaveBeenCalled();
    finishWrite();
    await new Promise((resolve) => setImmediate(resolve));
    expect(channel.ack).toHaveBeenCalledWith(message);
    const invalid = { ...message, content: Buffer.from('{}') };
    receive(invalid);
    expect(channel.nack).toHaveBeenCalledWith(invalid, false, false);
    const redelivered = { ...message, fields: { routingKey: 'review.commented', redelivered: true } };
    handle.mockRejectedValueOnce(new Error('Database unreachable'));
    receive(redelivered);
    await new Promise((resolve) => setImmediate(resolve));
    expect(channel.nack).toHaveBeenCalledWith(redelivered, false, false);
    const metrics = await appMetricsRegistry.metrics();
    expect(metrics).toMatch(/socialbook_events_published_total\{topic="review.commented",result="ok"\} 1/);
    expect(metrics).toMatch(/socialbook_messages_handled_total\{queue="socialbook.notification-delivery",topic="review.commented",result="acked"\} 1/);
    expect(metrics).toMatch(/result="dead_lettered"\} 1/);
    expect(channel.publish.mock.calls[0][3]).toEqual(expect.objectContaining({ timestamp: expect.any(Number) }));
    channel.emit('close');
    await consumer;
    await queue.onModuleDestroy();
  });
});
