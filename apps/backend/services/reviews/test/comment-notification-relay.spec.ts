import { Types } from 'mongoose';
import { QueueService } from '@socialbook/common/queue';
import { CommentNotificationRelay } from '../src/comments/comment-notification-relay.service';

jest.mock('amqplib', () => ({ connect: jest.fn() }));

describe('comment notification outbox relay', () => {
  const id = new Types.ObjectId();
  const pending = { _id: id, reviewId: 'review', user: 'reader', message: 'Great review', notificationTarget: 'author' };
  const payload = { commentId: id.toString(), reviewId: 'review', user: 'reader', message: 'Great review', targetUser: 'author' };
  const originalUrl = process.env.RABBITMQ_URL;

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.RABBITMQ_URL;
    else process.env.RABBITMQ_URL = originalUrl;
    jest.clearAllMocks();
  });

  it('keeps the comment pending through a broker failure and clears it on confirmation', async () => {
    const comments = {
      pendingNotifications: jest.fn().mockResolvedValue([pending]),
      markNotificationPublished: jest.fn().mockResolvedValue(undefined),
    };
    const queue = { configured: true, publishReviewCommented: jest.fn().mockRejectedValueOnce(new Error('Broker down')).mockResolvedValue(true) };
    const relay = new CommentNotificationRelay(comments as any, queue as any);
    await relay.flush();
    expect(comments.markNotificationPublished).not.toHaveBeenCalled();
    await relay.flush();
    expect(queue.publishReviewCommented).toHaveBeenLastCalledWith(payload, id.toString());
    expect(comments.markNotificationPublished).toHaveBeenCalledWith(id);
  });

  it('parks an invalid comment event instead of blocking later comments', async () => {
    const second = { ...pending, _id: new Types.ObjectId() };
    const comments = {
      pendingNotifications: jest.fn().mockResolvedValue([pending, second]),
      markNotificationPublished: jest.fn().mockResolvedValue(undefined),
      markNotificationFailed: jest.fn().mockResolvedValue(undefined),
    };
    const queue = { configured: true, publishReviewCommented: jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true) };
    const relay = new CommentNotificationRelay(comments as any, queue as any);
    await relay.flush();
    expect(comments.markNotificationFailed).toHaveBeenCalledWith(pending._id);
    expect(comments.markNotificationPublished).toHaveBeenCalledWith(second._id);
  });

  it('does not silently clear pending events when no broker is configured', async () => {
    delete process.env.RABBITMQ_URL;
    const queue = new QueueService();
    await expect(queue.publishReviewCommented(payload, id.toString())).resolves.toBe(false);
    const comments = {
      pendingNotifications: jest.fn().mockResolvedValue([pending]),
      markNotificationPublished: jest.fn(),
    };
    const relay = new CommentNotificationRelay(comments as any, queue);
    relay.onModuleInit();
    await relay.flush();
    relay.onModuleDestroy();
    expect(comments.markNotificationPublished).not.toHaveBeenCalled();
  });
});
