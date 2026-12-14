// Generates a few minutes of SocialBook activity so the Grafana dashboard
// "Socialbook Messaging" has something to show: reviews (with covers), some
// spam, comments, follows and imports. Local Compose stack only.
//
//   node scripts/demo-traffic.mjs                 # 12 readers, 3 minutes
//   READERS=30 MINUTES=10 RATE=4 node scripts/demo-traffic.mjs
//
// RATE is actions per second across all readers.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.BASE_URL || 'http://localhost:5173';
const readers = Number(process.env.READERS || 12);
const minutes = Number(process.env.MINUTES || 3);
const rate = Number(process.env.RATE || 3);
const suffix = randomUUID().slice(0, 6);
const password = 'Local-demo-' + randomUUID();

// Real Open Library cover IDs, so the cover-thumbnailer has work to do.
const books = [
  ['Dune', 'Science fiction', 12880166], ['The Hobbit', 'Fantasy', 14627509], ['Emma', 'Classic', 8231990],
  ['Beloved', 'Literary', 8235657], ['Neuromancer', 'Science fiction', 12726668], ['Rebecca', 'Mystery', 8406786],
  ['Dracula', 'Horror', 12216503], ['Middlemarch', 'Classic', 8232094], ['Hyperion', 'Science fiction', 6403950],
  ['The Secret History', 'Mystery', 8312097], ['Circe', 'Fantasy', 8740423], ['Persuasion', 'Classic', 8235126],
];
const praise = ['Could not put it down.', 'Slow start, wonderful ending.', 'The characters stay with you.',
  'Beautifully written.', 'Not for me, but I see the appeal.', 'Re-read it every few years.'];
const spam = ['Click here for free money!!!', 'BUY NOW AT MY CASINO, BEST BOOK DEALS EVER', 'see http://a.example http://b.example http://c.example'];
const imports = ['ursula le guin', 'agatha christie', 'terry pratchett', 'toni morrison', 'isaac asimov', 'jane austen'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

async function request(path, { method = 'GET', token, data } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(data && { 'Content-Type': 'application/json' }), ...(token && { authorization: 'Bearer ' + token }) },
    body: data && JSON.stringify(data),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} returned ${response.status}`);
  return text ? JSON.parse(text) : {};
}

async function signUp(index) {
  const username = `demo${index}-${suffix}`;
  await request('/api/signup', { method: 'POST', data: { username, firstName: 'Demo', lastName: 'Reader ' + index, email: username + '@example.test', password } });
  const { access_token: token } = await request('/api/login', { method: 'POST', data: { username, password } });
  return { username, token, reviews: [] };
}

console.log(`Signing up ${readers} readers...`);
const people = [];
for (let i = 0; i < readers; i++) people.push(await signUp(i));

// Everyone follows about half of the others, so fan-out has followers to write to.
for (const reader of people) {
  for (const other of people) {
    if (other !== reader && Math.random() < 0.5) {
      await request('/api/friends', { method: 'POST', token: reader.token, data: { friendId: other.username } }).catch(() => undefined);
    }
  }
}
// Half of the readers want e-mail, so digests and comment e-mails reach Mailpit.
for (const reader of people.filter((_, i) => i % 2 === 0)) {
  await request('/api/email-preferences', { method: 'PUT', token: reader.token, data: { enabled: true } }).catch(() => undefined);
}

const counts = { review: 0, spam: 0, comment: 0, import: 0, error: 0 };
const actions = [
  [55, async (reader) => {
    const [book, genre, cover] = pick(books);
    const created = await request('/api/reviews', { method: 'POST', token: reader.token, data: {
      book, genre, rating: 1 + Math.floor(Math.random() * 5), review: pick(praise), status: 'finished',
      coverUrl: `https://covers.openlibrary.org/b/id/${cover}-L.jpg`,
    } });
    reader.reviews.push(created.id);
    counts.review++;
  }],
  [10, async (reader) => {
    await request('/api/reviews', { method: 'POST', token: reader.token, data: {
      book: pick(books)[0], genre: 'Spam', rating: 1, review: pick(spam), status: 'finished' } });
    counts.spam++;
  }],
  [30, async (reader) => {
    const author = pick(people.filter((other) => other.reviews.length));
    if (!author) return;
    await request(`/api/reviews/${pick(author.reviews)}/comments`, { method: 'POST', token: reader.token, data: { message: pick(praise) } });
    counts.comment++;
  }],
  [5, async (reader) => {
    await request('/api/imports', { method: 'POST', token: reader.token, data: { query: pick(imports), source: 'openlibrary' } });
    counts.import++;
  }],
];
const total = actions.reduce((sum, [weight]) => sum + weight, 0);
const chooseAction = () => {
  let roll = Math.random() * total;
  for (const [weight, run] of actions) if ((roll -= weight) < 0) return run;
  return actions[0][1];
};

console.log(`Running ${rate} actions/s for ${minutes} min. Open Grafana: http://localhost:3000 (Socialbook Messaging)`);
const end = Date.now() + minutes * 60_000;
let tick = 0;
while (Date.now() < end) {
  for (let i = 0; i < rate; i++) chooseAction()(pick(people)).catch(() => { counts.error++; });
  if (++tick % 15 === 0) console.log(new Date().toISOString().slice(11, 19), JSON.stringify(counts));
  await delay(1000);
}
await delay(2000);
console.log('Done:', JSON.stringify(counts));
