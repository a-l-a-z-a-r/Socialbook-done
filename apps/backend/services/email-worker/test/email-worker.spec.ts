import { buildDigestEmail, buildNotificationEmail } from '../src/email/email-templates';
import { EmailWorker } from '../src/email/email-worker.service';

const setup = (overrides: Partial<Record<string, unknown>> = {}) => {
  const mailer = { configured: true, send: jest.fn().mockResolvedValue(undefined) };
  const preferences = { isEnabled: jest.fn().mockResolvedValue(true) };
  const keycloak = { findUserByUsername: jest.fn().mockResolvedValue({ username: 'author', email: 'author@gmail.com' }) };
  const deliveries = { exists: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) };
  const deps = { mailer, preferences, keycloak, deliveries, ...overrides } as any;
  const worker = new EmailWorker({ configured: true } as any, deps.mailer, deps.preferences, deps.keycloak, deps.deliveries);
  return { worker, ...deps };
};

const comment = { reviewId: 'r1', commentId: 'c1', user: 'alice', targetUser: 'author' };

describe('EmailWorker', () => {
  it('looks up the address, e-mails it and records a receipt keyed by the message id', async () => {
    const { worker, mailer, keycloak, deliveries } = setup();
    await expect(worker.handleEvent('review.commented', 'msg-1', comment)).resolves.toBe('sent');
    expect(keycloak.findUserByUsername).toHaveBeenCalledWith('author');
    expect(mailer.send).toHaveBeenCalledWith('author@gmail.com', expect.objectContaining({
      subject: 'SocialBook: alice commented on your review',
    }));
    expect(deliveries.create).toHaveBeenCalledWith({ sourceEventId: 'msg-1', user: 'author', type: 'review.commented' });
  });

  it('does not e-mail twice when RabbitMQ redelivers a message', async () => {
    const { worker, mailer } = setup({ deliveries: { exists: jest.fn().mockResolvedValue({ _id: 'x' }), create: jest.fn() } });
    await expect(worker.handleEvent('review.commented', 'msg-1', comment)).resolves.toBe('duplicate');
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('sends nothing to a reader who has not opted in', async () => {
    const { worker, mailer, keycloak } = setup({ preferences: { isEnabled: jest.fn().mockResolvedValue(false) } });
    await expect(worker.handleEvent('review.commented', 'msg-2', comment)).resolves.toBe('opted_out');
    expect(keycloak.findUserByUsername).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('skips a reader without an e-mail address', async () => {
    const { worker, mailer } = setup({ keycloak: { findUserByUsername: jest.fn().mockResolvedValue({ username: 'author' }) } });
    await expect(worker.handleEvent('review.commented', 'msg-3', comment)).resolves.toBe('no_email');
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('lets an SMTP failure propagate so the queue retries the message', async () => {
    const { worker, deliveries } = setup({ mailer: { configured: true, send: jest.fn().mockRejectedValue(new Error('SMTP down')) } });
    await expect(worker.handleEvent('review.commented', 'msg-4', comment)).rejects.toThrow('SMTP down');
    expect(deliveries.create).not.toHaveBeenCalled();
  });

  it('describes booklist updates with the event message', async () => {
    const { worker, mailer } = setup();
    await worker.handleEvent('booklist.updated', 'msg-5', { ownerId: 'bob', targetUser: 'author', message: 'added Dune to Classics', booklistId: 'b1' });
    expect(mailer.send.mock.calls[0][1].subject).toBe('SocialBook: bob added Dune to Classics');
  });

  it('sends the weekly digest and keys its receipt by the deterministic digest id', async () => {
    const { worker, mailer, deliveries } = setup();
    const digest = { targetUser: 'author', weekStart: '2026-12-07', reviewCount: 3,
      topBooks: [{ book: 'Dune', reviews: 2, averageRating: 4.5 }] };
    await expect(worker.handleEvent('digest.weekly', 'digest:2026-12-07:author', digest)).resolves.toBe('sent');
    const email = mailer.send.mock.calls[0][1];
    expect(email.subject).toBe('SocialBook: your week in books (2026-12-07)');
    expect(email.text).toContain('1. Dune: 2 reviews, average 4.5/5');
    expect(deliveries.create).toHaveBeenCalledWith({ sourceEventId: 'digest:2026-12-07:author', user: 'author', type: 'digest.weekly' });
  });
});

describe('digest e-mail template', () => {
  it('escapes book titles and handles a single review with no top books', () => {
    const many = buildDigestEmail({ weekStart: '2026-12-07', reviewCount: 2, link: 'https://x',
      topBooks: [{ book: '<b>Dune</b>', reviews: 1, averageRating: 5 }] });
    expect(many.html).toContain('&lt;b&gt;Dune&lt;/b&gt;');
    expect(many.text).toContain('1 review,');
    const one = buildDigestEmail({ weekStart: '2026-12-07', reviewCount: 1, link: 'https://x', topBooks: [] });
    expect(one.text).toContain('wrote 1 review on');
    expect(one.html).not.toContain('<ol>');
  });
});

describe('notification e-mail template', () => {
  it('escapes HTML and keeps the subject on one line', () => {
    const email = buildNotificationEmail({
      type: 'review.commented',
      actor: '<script>alert(1)</script>',
      message: 'commented\r\nBcc: victim@example.com',
      link: 'https://socialbook.example/notifications',
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.subject).not.toMatch(/[\r\n]/);
  });
});
