export type EmailContent = { subject: string; text: string; html: string };

export type NotificationEmail = {
  type: 'review.commented' | 'booklist.updated';
  actor: string;
  message: string;
  link: string;
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** Header values must be one line: a newline would let user text add headers. */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim().slice(0, 150);

export function buildNotificationEmail(input: NotificationEmail): EmailContent {
  const sentence = `${input.actor} ${input.message}`;
  const subject = oneLine(`SocialBook: ${sentence}`);
  const text = [
    `Hi,`,
    ``,
    `${sentence} on SocialBook.`,
    ``,
    `Open SocialBook: ${input.link}`,
    ``,
    `You get this e-mail because you turned on e-mail notifications in your profile.`,
    `Turn them off on your profile page at any time.`,
  ].join('\n');
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.5">
<p>Hi,</p>
<p><strong>${escapeHtml(input.actor)}</strong> ${escapeHtml(input.message)} on SocialBook.</p>
<p><a href="${escapeHtml(input.link)}">${input.type === 'review.commented' ? 'View the review' : 'Open SocialBook'}</a></p>
<p style="color:#666;font-size:12px">You get this e-mail because you turned on e-mail notifications in your profile.
You can turn them off on your profile page at any time.</p>
</body></html>`;
  return { subject, text, html };
}

export type DigestEmail = {
  weekStart: string;
  reviewCount: number;
  topBooks: { book: string; reviews: number; averageRating: number }[];
  link: string;
};

/** The weekly community digest (digest.weekly events from the digest-scheduler). */
export function buildDigestEmail(input: DigestEmail): EmailContent {
  const subject = oneLine(`SocialBook: your week in books (${input.weekStart})`);
  const lines = input.topBooks.map((entry, index) =>
    `${index + 1}. ${entry.book}: ${entry.reviews} review${entry.reviews === 1 ? '' : 's'}, average ${entry.averageRating}/5`);
  const text = [
    `Hi,`,
    ``,
    `Readers wrote ${input.reviewCount} review${input.reviewCount === 1 ? '' : 's'} on SocialBook in the week of ${input.weekStart}.`,
    ...(lines.length ? [``, `Most reviewed:`, ...lines] : []),
    ``,
    `Open SocialBook: ${input.link}`,
    ``,
    `You get this e-mail because you turned on e-mail notifications in your profile.`,
    `Turn them off on your profile page at any time.`,
  ].join('\n');
  const items = input.topBooks.map((entry) =>
    `<li><strong>${escapeHtml(entry.book)}</strong>: ${entry.reviews} review${entry.reviews === 1 ? '' : 's'}, average ${entry.averageRating}/5</li>`).join('');
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;line-height:1.5">
<p>Hi,</p>
<p>Readers wrote <strong>${input.reviewCount}</strong> review${input.reviewCount === 1 ? '' : 's'} on SocialBook in the week of ${escapeHtml(input.weekStart)}.</p>
${items ? `<p>Most reviewed:</p><ol>${items}</ol>` : ''}
<p><a href="${escapeHtml(input.link)}">Open SocialBook</a></p>
<p style="color:#666;font-size:12px">You get this e-mail because you turned on e-mail notifications in your profile.
You can turn them off on your profile page at any time.</p>
</body></html>`;
  return { subject, text, html };
}
