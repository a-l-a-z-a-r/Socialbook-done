import { FanoutService, FANOUT_QUEUE } from '../src/feed/fanout.service';
import { FollowersClient } from '../src/feed/followers.client';

const review = { id: 'r1', user: 'ana', action: 'reviewed', book: 'Dune', rating: 5, review: 'Great',
  status: 'review', created_at: new Date().toISOString() };

function setup(followers: string[] = ['ben', 'cy', 'ana']) {
  const queue = { configured: true, consumeForever: jest.fn() };
  const client = { followersOf: jest.fn().mockResolvedValue(followers) };
  const entries = {
    insertMany: jest.fn().mockResolvedValue([]),
    updateMany: jest.fn(() => ({ exec: jest.fn().mockResolvedValue({ modifiedCount: 3 }) })),
  };
  const flagged = {
    exists: jest.fn().mockResolvedValue(null),
    updateOne: jest.fn(() => ({ exec: jest.fn().mockResolvedValue({}) })),
  };
  return { queue, client, entries, flagged, service: new FanoutService(queue as any, client as any, entries as any, flagged as any) };
}

describe('FanoutService', () => {
  it('writes a review to the author and every follower once', async () => {
    const { service, entries } = setup();
    await expect(service.handleEvent('review.created', 'e1', review)).resolves.toBe(3);
    const docs = entries.insertMany.mock.calls[0][0];
    expect(docs.map((doc: { owner: string }) => doc.owner)).toEqual(['ana', 'ben', 'cy']);
    expect(docs[0]).toMatchObject({ actor: 'ana', kind: 'review', reviewId: 'r1', sourceEventId: 'e1', text: 'rated Dune 5/5' });
    expect(entries.insertMany.mock.calls[0][1]).toEqual({ ordered: false });
  });

  it('writes a booklist update to its one target', async () => {
    const { service, entries } = setup();
    await service.handleEvent('booklist.updated', 'e2', { ownerId: 'ana', targetUser: 'ben', booklistId: 'b1',
      booklistName: 'Sci-fi', action: 'created', message: 'created Sci-fi' });
    expect(entries.insertMany.mock.calls[0][0]).toEqual([expect.objectContaining({ owner: 'ben', kind: 'booklist' })]);
  });

  it('records a flag and hides the review everywhere', async () => {
    const { service, entries, flagged } = setup();
    await expect(service.handleEvent('review.flagged', 'e3', { reviewId: 'r1', source: 'review' })).resolves.toBe(3);
    expect(flagged.updateOne).toHaveBeenCalledWith({ reviewId: 'r1' }, { $set: { reviewId: 'r1' } }, { upsert: true });
    expect(entries.updateMany).toHaveBeenCalledWith({ reviewId: 'r1', hidden: false }, { $set: { hidden: true } });
  });

  it('leaves the review visible when only a comment under it was flagged', async () => {
    const { service, entries } = setup();
    await expect(service.handleEvent('review.flagged', 'e5', { reviewId: 'r1', source: 'comment' })).resolves.toBe(0);
    expect(entries.updateMany).not.toHaveBeenCalled();
  });

  it('hides a review whose flag arrived before the review itself', async () => {
    const { service, entries, flagged } = setup();
    flagged.exists.mockResolvedValueOnce({ _id: 'x' });
    await service.handleEvent('review.created', 'e4', review);
    expect(entries.insertMany).toHaveBeenCalled();
    expect(entries.updateMany).toHaveBeenCalledWith({ reviewId: 'r1', hidden: false }, { $set: { hidden: true } });
    expect(flagged.updateOne).not.toHaveBeenCalled();
  });

  it('accepts a partial redelivery but rethrows other write errors', async () => {
    const { service, entries } = setup();
    entries.insertMany.mockRejectedValueOnce({ writeErrors: [{ code: 11000 }, { err: { code: 11000 } }] });
    await expect(service.handleEvent('review.created', 'e1', review)).resolves.toBe(3);
    entries.insertMany.mockRejectedValueOnce({ writeErrors: [{ code: 11000 }, { code: 121 }] });
    await expect(service.handleEvent('review.created', 'e1', review)).rejects.toBeDefined();
  });

  it('consumes its queue', () => {
    const { service, queue } = setup();
    service.onModuleInit();
    expect(queue.consumeForever).toHaveBeenCalledWith(FANOUT_QUEUE, expect.any(Function), expect.any(Function));
    service.onModuleDestroy();
  });
});

describe('FollowersClient', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });

  it('returns no followers when the social service is not configured', async () => {
    delete process.env.SOCIAL_SERVICE_URL;
    await expect(new FollowersClient().followersOf('ana')).resolves.toEqual([]);
  });

  it('asks the social service with the internal key and throws on errors', async () => {
    process.env.SOCIAL_SERVICE_URL = 'http://social:5000';
    process.env.INTERNAL_API_KEY = 'k';
    const ok = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ followers: ['ben', '', 7] }) });
    await expect(new FollowersClient().followersOf('a b', ok as any)).resolves.toEqual(['ben']);
    expect(String(ok.mock.calls[0][0])).toBe('http://social:5000/api/internal/followers/a%20b');
    expect(ok.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer k' });
    const down = jest.fn().mockResolvedValue({ ok: false, status: 503 });
    await expect(new FollowersClient().followersOf('ana', down as any)).rejects.toThrow('503');
  });
});
