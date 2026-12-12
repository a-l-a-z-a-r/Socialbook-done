/**
 * User-based collaborative filtering, written to be read top to bottom.
 *
 * 1. Agreement: two readers who rated the same books are compared book by
 *    book. Identical stars = 1, opposite ends of the scale (1 vs 5) = 0.
 * 2. Confidence: agreeing on one book is weak evidence, on ten books strong,
 *    so the agreement is shrunk by shared / (shared + SHRINK).
 * 3. Neighbours: the readers with the highest weight (agreement x confidence).
 * 4. Prediction: for each book a neighbour rated and you did not, the
 *    weighted average of the neighbours' stars.
 */

export type RatingRow = { user: string; book: string; rating: number; genre?: string };

export type Neighbour = { user: string; agreement: number; shared: number; weight: number };

export type Suggestion = {
  book: string;
  genre?: string;
  predictedRating: number;
  supporters: number;
  reason: string;
};

export const SHRINK = 2;
export const MIN_AGREEMENT = 0.5;
export const MAX_NEIGHBOURS = 25;
export const MIN_PREDICTED = 3.5;

/** 1 - average star difference / 4, over the books both readers rated. */
export function agreement(mine: Map<string, number>, theirs: Map<string, number>) {
  let shared = 0;
  let difference = 0;
  for (const [book, rating] of mine) {
    const other = theirs.get(book);
    if (other === undefined) continue;
    shared++;
    difference += Math.abs(rating - other);
  }
  if (shared === 0) return { agreement: 0, shared: 0 };
  return { agreement: 1 - difference / shared / 4, shared };
}

export function groupByUser(rows: RatingRow[]) {
  const byUser = new Map<string, Map<string, number>>();
  for (const row of rows) {
    if (!byUser.has(row.user)) byUser.set(row.user, new Map());
    byUser.get(row.user)!.set(row.book, row.rating);
  }
  return byUser;
}

export function findNeighbours(user: string, rows: RatingRow[]): Neighbour[] {
  const byUser = groupByUser(rows);
  const mine = byUser.get(user);
  if (!mine) return [];
  const neighbours: Neighbour[] = [];
  for (const [other, theirs] of byUser) {
    if (other === user) continue;
    const result = agreement(mine, theirs);
    if (result.shared === 0 || result.agreement < MIN_AGREEMENT) continue;
    const weight = result.agreement * (result.shared / (result.shared + SHRINK));
    neighbours.push({ user: other, agreement: result.agreement, shared: result.shared, weight });
  }
  return neighbours.sort((a, b) => b.weight - a.weight).slice(0, MAX_NEIGHBOURS);
}

export function suggest(user: string, rows: RatingRow[], limit = 10): Suggestion[] {
  const neighbours = findNeighbours(user, rows);
  if (neighbours.length === 0) return [];
  const weightOf = new Map(neighbours.map((n) => [n.user, n.weight]));
  const alreadyRated = new Set(rows.filter((r) => r.user === user).map((r) => r.book));

  const totals = new Map<string, { weighted: number; weights: number; supporters: number; genre?: string }>();
  for (const row of rows) {
    const weight = weightOf.get(row.user);
    if (weight === undefined || alreadyRated.has(row.book)) continue;
    const total = totals.get(row.book) ?? { weighted: 0, weights: 0, supporters: 0, genre: row.genre };
    total.weighted += weight * row.rating;
    total.weights += weight;
    total.supporters++;
    total.genre ??= row.genre;
    totals.set(row.book, total);
  }

  return [...totals.entries()]
    .map(([book, t]) => {
      const predictedRating = Number((t.weighted / t.weights).toFixed(2));
      const readers = t.supporters === 1 ? '1 reader' : `${t.supporters} readers`;
      return {
        book,
        genre: t.genre,
        predictedRating,
        supporters: t.supporters,
        reason: `Loved by ${readers} with taste like yours`,
      };
    })
    .filter((s) => s.predictedRating >= MIN_PREDICTED)
    .sort((a, b) => b.predictedRating - a.predictedRating || b.supporters - a.supporters || a.book.localeCompare(b.book))
    .slice(0, limit);
}
