// Generates SocialBook activity so RabbitMQ, Prometheus and Grafana have a lot
// to show: reviews (with covers), spam, comments, replies, public booklists,
// follows and imports. Every action is printed as it happens, with the event
// it sends through RabbitMQ.
//
//   node scripts/demo-traffic.mjs                          # local Compose stack
//   $env:BASE_URL="https://socialbook.204-168-223-99.nip.io"; node scripts/demo-traffic.mjs
//   $env:RATE=20; $env:MINUTES=10; node scripts/demo-traffic.mjs
//
// Options (environment variables):
//   RATE=8        actions per second across all readers
//   MINUTES=5     how long to run
//   READERS=20    demo accounts to create
//   QUIET=1       print only the summary lines, not every action
//   EMAIL=1       also turn on e-mail for half the readers (local Mailpit only;
//                 against the live site this would make Gmail send to fake
//                 addresses, so it is off unless you ask for it)
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const base = process.env.BASE_URL || 'http://localhost:5173';
const readers = Number(process.env.READERS || 20);
const minutes = Number(process.env.MINUTES || 5);
const rate = Number(process.env.RATE || 8);
const quiet = process.env.QUIET === '1';
const local = /localhost|127\.0\.0\.1/.test(base);
const emails = process.env.EMAIL === '1' || (local && process.env.EMAIL !== '0');
const suffix = randomUUID().slice(0, 6);
const password = 'Local-demo-' + randomUUID();

const c = (code) => (s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const dim = c(2), green = c(32), yellow = c(33), red = c(31), cyan = c(36), magenta = c(35), bold = c(1);
const time = () => dim(new Date().toTimeString().slice(0, 8));
const log = (...parts) => { if (!quiet) console.log(time(), ...parts); };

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
const listNames = ['Summer reading', 'Favourites', 'To read next', 'Book club picks', 'Classics to try'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

async function request(path, { method = 'GET', token, data } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(data && { 'Content-Type': 'application/json' }), ...(token && { authorization: 'Bearer ' + token }) },
    body: data && JSON.stringify(data),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} returned ${response.status}`);
  return text ? JSON.parse(text) : {};
}
const idOf = (doc) => doc?.id ?? doc?._id;

async function signUp(index) {
  const username = `demo${index}-${suffix}`;
  await request('/api/signup', { method: 'POST', data: { username, firstName: 'Demo', lastName: 'Reader ' + index, email: username + '@example.test', password } });
  const { access_token: token } = await request('/api/login', { method: 'POST', data: { username, password } });
  log(green('signup '), bold(username), dim('users → Keycloak · no event'));
  return { username, token, reviews: [], comments: [], lists: [] };
}

console.log(bold(`SocialBook demo traffic → ${base}`));
console.log(`Signing up ${readers} readers...`);
const people = [];
for (let i = 0; i < readers; i += 5) {
  const batch = await Promise.all(Array.from({ length: Math.min(5, readers - i) }, (_, j) => signUp(i + j).catch((e) => { console.log(red('signup failed: ' + e.message)); return null; })));
  people.push(...batch.filter(Boolean));
}
if (people.length < 2) { console.log(red('Need at least 2 readers; stopping.')); process.exit(1); }

// Everyone follows about half of the others, so fan-out has followers to write to.
let follows = 0;
await Promise.all(people.map(async (reader) => {
  for (const other of people) {
    if (other !== reader && Math.random() < 0.5) {
      await request('/api/friends', { method: 'POST', token: reader.token, data: { friendId: other.username } }).then(() => follows++, () => undefined);
    }
  }
}));
console.log(`${follows} follows created ${dim('(social · no event)')}`);
if (emails) {
  for (const reader of people.filter((_, i) => i % 2 === 0)) {
    await request('/api/email-preferences', { method: 'PUT', token: reader.token, data: { enabled: true } }).catch(() => undefined);
  }
  console.log('E-mail turned on for half the readers');
} else {
  console.log(dim('E-mail left off (set EMAIL=1 to turn it on)'));
}

const counts = { review: 0, spam: 0, comment: 0, reply: 0, list: 0, import: 0, error: 0 };
const actions = [
  [45, async (reader) => {
    const [book, genre, cover] = pick(books);
    const rating = 1 + Math.floor(Math.random() * 5);
    const created = await request('/api/reviews', { method: 'POST', token: reader.token, data: {
      book, genre, rating, review: pick(praise), status: 'finished',
      coverUrl: `https://covers.openlibrary.org/b/id/${cover}-L.jpg`,
    } });
    reader.reviews.push(idOf(created));
    counts.review++;
    log(cyan('review '), bold(reader.username), `"${book}" ${yellow(stars(rating))}`, dim('→ review.created → 6 queues'));
  }],
  [8, async (reader) => {
    const text = pick(spam);
    await request('/api/reviews', { method: 'POST', token: reader.token, data: {
      book: pick(books)[0], genre: 'Spam', rating: 1, review: text, status: 'finished' } });
    counts.spam++;
    log(red('spam   '), bold(reader.username), `"${text.slice(0, 30)}…"`, dim('→ review.created → moderation → review.flagged'));
  }],
  [25, async (reader) => {
    const author = pick(people.filter((other) => other !== reader && other.reviews.length));
    if (!author) return;
    const created = await request(`/api/reviews/${pick(author.reviews)}/comments`, { method: 'POST', token: reader.token, data: { message: pick(praise) } });
    if (idOf(created)) author.comments.push({ id: idOf(created), by: reader });
    counts.comment++;
    log(magenta('comment'), bold(reader.username), 'on', author.username, dim('→ outbox → review.commented → inbox, e-mail, moderation'));
  }],
  [8, async (reader) => {
    const author = pick(people.filter((other) => other.comments.some((x) => x.by !== reader)));
    if (!author) return;
    const target = pick(author.comments.filter((x) => x.by !== reader));
    await request(`/api/comments/${target.id}/replies`, { method: 'POST', token: reader.token, data: { message: 'Agreed! ' + pick(praise) } });
    counts.reply++;
    log(magenta('reply  '), bold(reader.username), 'to', target.by.username, dim('→ review.commented'));
  }],
  [9, async (reader) => {
    let list = pick(reader.lists.length && Math.random() < 0.6 ? reader.lists : [null]);
    if (!list) {
      const created = await request('/api/booklists', { method: 'POST', token: reader.token, data: { name: pick(listNames), visibility: 'public' } });
      list = idOf(created);
      if (list) reader.lists.push(list);
    }
    const [book] = pick(books);
    await request(`/api/booklists/${list}/items`, { method: 'POST', token: reader.token, data: { bookId: book } });
    counts.list++;
    log(green('list   '), bold(reader.username), `added "${book}"`, dim('→ booklist.updated → inbox, e-mail, timelines'));
  }],
  [5, async (reader) => {
    const query = pick(imports);
    await request('/api/imports', { method: 'POST', token: reader.token, data: { query, source: 'openlibrary' } });
    counts.import++;
    log(yellow('import '), bold(reader.username), `"${query}"`, dim('→ import.requested → import-jobs → Open Library'));
  }],
];
const total = actions.reduce((sum, [weight]) => sum + weight, 0);
const chooseAction = () => {
  let roll = Math.random() * total;
  for (const [weight, run] of actions) if ((roll -= weight) < 0) return run;
  return actions[0][1];
};

console.log(bold(`Running ${rate} actions/s for ${minutes} min.`), 'Watch RabbitMQ (Queues), Grafana (Socialbook Messaging) and Prometheus.');
const summary = () => console.log(time(), bold('totals'), Object.entries(counts).map(([k, v]) => `${k} ${k === 'error' && v ? red(v) : v}`).join(' · '));
const end = Date.now() + minutes * 60_000;
let tick = 0;
while (Date.now() < end) {
  for (let i = 0; i < rate; i++) {
    const reader = pick(people);
    chooseAction()(reader).catch((e) => { counts.error++; log(red('error  '), reader.username, dim(e.message)); });
  }
  if (++tick % 5 === 0) summary();
  await delay(1000);
}
await delay(3000);
summary();
console.log(`Done. The ${people.length} demo accounts (demo*-${suffix}) stay; delete them from Admin → Users if needed.`);
