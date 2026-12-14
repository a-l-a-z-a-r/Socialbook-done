import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.BASE_URL || 'http://localhost:5173';
const issuer = process.env.KEYCLOAK_URL || 'http://localhost:8081';
const suffix = randomUUID().slice(0, 8);
const password = 'Local-demo-' + randomUUID();

async function request(path, { method = 'GET', token, data } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(data && { 'Content-Type': 'application/json' }),
      ...(token && { authorization: 'Bearer ' + token }),
    },
    body: data && JSON.stringify(data),
    signal: AbortSignal.timeout(6000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(method + ' ' + path + ' returned ' + response.status);
  return result;
}

async function until(task, by, durationMs = 90000) {
  const deadline = Date.now() + durationMs;
  while (Date.now() < deadline) {
    try {
      const result = await task();
      if (by(result)) return result;
    } catch {
      // Retry while the container or asynchronous projection starts.
    }
    await delay(1000);
  }
  throw new Error('Timed out waiting for the smoke test dependency or result');
}

async function reader(name) {
  const username = name + '-' + suffix;
  await request('/api/signup', {
    method: 'POST',
    data: { username, firstName: 'Demo', lastName: 'Reader', email: username + '@example.test', password },
  });
  const { access_token: token } = await request('/api/login', {
    method: 'POST', data: { username, password },
  });
  if (!token) throw new Error('Keycloak issued no access token');
  return { username, token };
}

const frontend = await fetch(base);
if (!frontend.ok || !(await frontend.text()).includes('Socialbook')) {
  throw new Error('Frontend did not serve its HTML page');
}

await until(() => fetch(issuer + '/realms/socialbook/.well-known/openid-configuration'), (response) => response.ok);
for (const service of ['reviews', 'users', 'social', 'notifications', 'booklists', 'suggestions', 'email-preferences',
  'import-jobs', 'timeline', 'moderation', 'search', 'covers']) {
  await request('/api/' + service + '/health');
}

const author = await reader('author');
const commenter = await reader('commenter');
const review = await request('/api/reviews', {
  method: 'POST',
  token: author.token,
  data: { book: 'Demo book ' + suffix, rating: 5, review: 'A course test review', genre: 'Mystery', status: 'finished' },
});
const { shelf } = await request('/api/shelf', { token: author.token });
if (!shelf.finished.includes(review.book)) throw new Error('Persisted shelf is missing the finished review');
const otherShelf = await request('/api/shelf', { token: commenter.token });
if (otherShelf.shelf.finished.includes(review.book)) throw new Error('Reader shelves are not isolated');

await request('/api/reviews/' + review.id + '/comments', {
  method: 'POST', token: commenter.token, data: { message: 'A course test comment' },
});
await until(
  () => request('/api/notifications', { token: author.token }),
  ({ notifications }) => notifications.filter(({ reviewId }) => reviewId === review.id).length === 1,
  30000,
);

// Following is idempotent, and Social reads public booklists from Booklists
// over the authenticated internal API.
for (let attempt = 0; attempt < 2; attempt += 1) {
  await request('/api/friends', { method: 'POST', token: commenter.token, data: { friendId: author.username } });
}
const { friends } = await request('/api/friends', { token: commenter.token });
if (friends.filter(({ friendId }) => friendId === author.username).length !== 1) {
  throw new Error('Following twice created a duplicate relation');
}
const friendLists = await request('/api/friends/' + author.username + '/booklists', { token: commenter.token });
if (!Array.isArray(friendLists.booklists)) throw new Error('Social could not read public booklists');

// Recommendations: the commenter rates the same book the same way, so the
// author's other book should be suggested to them ("readers like you").
const mailpit = process.env.MAILPIT_URL || 'http://localhost:8025';
await request('/api/reviews', {
  method: 'POST', token: author.token,
  data: { book: 'Second book ' + suffix, rating: 5, review: 'Also great', genre: 'Mystery', status: 'finished' },
});
await request('/api/reviews', {
  method: 'POST', token: commenter.token,
  data: { book: review.book, rating: 5, review: 'Agree', genre: 'Mystery', status: 'finished' },
});
await until(
  () => request('/api/suggestions', { token: commenter.token }),
  ({ suggestions }) => suggestions.some(({ book }) => book === 'Second book ' + suffix),
  30000,
);

// E-mail: nothing is sent until the author opts in; after that a comment
// reaches the author's inbox (Mailpit stands in for Gmail locally).
await request('/api/email-preferences', { method: 'PUT', token: author.token, data: { enabled: true } });
await request('/api/reviews/' + review.id + '/comments', {
  method: 'POST', token: commenter.token, data: { message: 'A second comment, by e-mail' },
});
await until(
  async () => (await fetch(mailpit + '/api/v1/search?query=' + encodeURIComponent('to:' + author.username + '@example.test'))).json(),
  ({ messages }) => messages?.length === 1,
  30000,
);

// Feed fan-out: the commenter follows the author, so the author's second
// review was copied into the commenter's timeline.
const inTimeline = (entries, book) => entries.some((entry) => entry.book === book);
await until(
  () => request('/api/timeline', { token: commenter.token }),
  ({ entries }) => inTimeline(entries, 'Second book ' + suffix),
  30000,
);

// Search indexer: reviews become searchable after their batch is written.
const searchFor = (text) => request('/api/search?q=' + encodeURIComponent(text), { token: commenter.token });
await until(() => searchFor(suffix), ({ results }) => results.some(({ book }) => book === 'Second book ' + suffix), 30000);

// Moderation: a spam review is flagged (review.flagged), then hidden from
// followers' timelines and dropped from search by two other services.
const spam = await request('/api/reviews', {
  method: 'POST', token: author.token,
  data: { book: 'Spam book ' + suffix, rating: 1, review: 'Click here for free money', genre: 'Mystery', status: 'finished' },
});
await until(
  () => request('/api/moderation/flags/mine', { token: author.token }),
  ({ flags }) => flags.some(({ reviewId }) => reviewId === spam.id),
  30000,
);
await until(
  async () => ({ timeline: await request('/api/timeline', { token: commenter.token }), search: await searchFor('spam ' + suffix) }),
  ({ timeline, search }) => !inTimeline(timeline.entries, spam.book) && !search.results.some(({ book }) => book === spam.book),
  30000,
);
await delay(3000);
if (inTimeline((await request('/api/timeline', { token: commenter.token })).entries, spam.book)) {
  throw new Error('A flagged review reappeared in a follower timeline');
}

console.log('SocialBook frontend, thirteen API services, identity, persistence, event delivery, fan-out, search, moderation and internal calls passed');
