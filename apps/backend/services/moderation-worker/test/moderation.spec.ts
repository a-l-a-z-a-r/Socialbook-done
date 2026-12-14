import { appMetricsRegistry } from '@socialbook/common';
import { MODERATION_QUEUE, ModerationWorker } from '../src/moderation/moderation-worker.service';
import { blockedWords, checkText } from '../src/moderation/rules';

describe('moderation rules', () => {
  it.each([
    ['a normal review', 'A slow start, but the last hundred pages are wonderful.', []],
    ['spam words', 'Click HERE for free money', ['blocked_word']],
    ['link spam', 'see http://a.example http://b.example https://c.example', ['too_many_links']],
    ['shouting', 'THIS IS THE WORST BOOK I HAVE EVER READ', ['shouting']],
    ['keyboard mashing', 'meh!!!!!!!!!!!!', ['repeated_characters']],
  ])('%s', (_title, text, reasons) => {
    expect(checkText(text)).toEqual(reasons);
  });

  it('adds words from the environment', () => {
    expect(blockedWords(' Spoiler , ,')).toContain('spoiler');
    expect(checkText('huge spoiler ahead', blockedWords('spoiler'))).toEqual(['blocked_word']);
  });
});

describe('ModerationWorker', () => {
  const review = { id: 'r1', user: 'troll', action: 'reviewed', book: 'Dune', rating: 1, review: 'buy now at my casino',
    status: 'review', created_at: '2026-12-14T10:00:00Z' };

  function setup() {
    const queue = { configured: true, consumeForever: jest.fn(), publishReviewFlagged: jest.fn().mockResolvedValue(true) };
    const flags = { create: jest.fn().mockResolvedValue({}) };
    return { queue, flags, worker: new ModerationWorker(queue as any, flags as any) };
  }

  it('lets clean text through without publishing', async () => {
    const { worker, queue } = setup();
    await expect(worker.handleEvent('review.created', 'e1', { ...review, review: 'Lovely.' })).resolves.toBe('clean');
    expect(queue.publishReviewFlagged).not.toHaveBeenCalled();
  });

  it('stores a flag and publishes review.flagged with a stable id', async () => {
    const { worker, queue, flags } = setup();
    await expect(worker.handleEvent('review.created', 'e2', review)).resolves.toBe('flagged');
    expect(flags.create).toHaveBeenCalledWith(expect.objectContaining({ sourceEventId: 'e2', reviewId: 'r1', reasons: ['blocked_word'] }));
    expect(queue.publishReviewFlagged).toHaveBeenCalledWith(
      expect.objectContaining({ reviewId: 'r1', source: 'review', flagged_at: expect.any(String) }), 'flag:e2');
    expect(await appMetricsRegistry.metrics()).toMatch(/moderation_reasons_total\{reason="blocked_word"\} 1/);
  });

  it('checks comments too and republishes on redelivery', async () => {
    const { worker, queue, flags } = setup();
    flags.create.mockRejectedValueOnce({ code: 11000 });
    const comment = { reviewId: 'r1', commentId: 'c1', user: 'troll', targetUser: 'me', message: 'NOOOOOOOOOOOOOO' };
    await expect(worker.handleEvent('review.commented', 'e3', comment)).resolves.toBe('duplicate');
    expect(queue.publishReviewFlagged).toHaveBeenCalledWith(expect.objectContaining({ commentId: 'c1', source: 'comment' }), 'flag:e3');
  });

  it('skips events with no text or no review id, and surfaces database errors', async () => {
    const { worker, flags } = setup();
    await expect(worker.handleEvent('review.commented', 'e4', { reviewId: 'r1', commentId: 'c', user: 'a', targetUser: 'b' })).resolves.toBe('skipped');
    await expect(worker.handleEvent('review.created', 'e5', { ...review, id: undefined })).resolves.toBe('skipped');
    flags.create.mockRejectedValueOnce(new Error('down'));
    await expect(worker.handleEvent('review.created', 'e6', review)).rejects.toThrow('down');
  });

  it('starts consuming its queue', () => {
    const { worker, queue } = setup();
    worker.onModuleInit();
    expect(queue.consumeForever).toHaveBeenCalledWith(MODERATION_QUEUE, expect.any(Function), expect.any(Function));
    worker.onModuleDestroy();
  });
});
