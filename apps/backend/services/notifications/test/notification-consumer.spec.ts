import { Types } from 'mongoose';
import { NotificationConsumer } from '../src/notifications/notification-consumer.service';
import { NotificationsService } from '../src/notifications/notifications.service';

describe('notification consumer', () => {
  const id = new Types.ObjectId();
  const payload = { commentId: id.toString(), reviewId: 'review', user: 'reader', targetUser: 'author' };

  it('stores the recipient and uses an idempotent upsert for deliveries and replays', async () => {
    const exec = jest.fn().mockResolvedValue(undefined).mockRejectedValueOnce({ code: 11000 });
    const model = { updateOne: jest.fn().mockReturnValue({ exec }) };
    const notifications = new NotificationsService(model as any);
    const consumer = new NotificationConsumer({ configured: false } as any, notifications);
    consumer.onModuleInit();
    await consumer.handleEvent('review.commented', id.toString(), payload);
    await consumer.handleEvent('review.commented', id.toString(), { ...payload, parentCommentId: 'parent' });
    await consumer.handleEvent('booklist.updated', 'list-event', {
      targetUser: 'reader', ownerId: 'author', message: 'updated a list', booklistId: 'list',
    });
    expect(model.updateOne).toHaveBeenCalledWith({ sourceEventId: id.toString() }, {
      $setOnInsert: expect.objectContaining({ actor: 'reader', user: 'author', read: false, type: 'review.commented' }),
    }, { upsert: true, timestamps: false });
    exec.mockRejectedValueOnce(new Error('Database unreachable'));
    await expect(consumer.handleEvent('review.commented', id.toString(), payload)).rejects.toThrow('Database unreachable');
    consumer.onModuleDestroy();
  });
});
