import { agreement, findNeighbours, suggest } from '../src/recommendations/collaborative-filter';

const rows = [
  // "me" loves classic sci-fi
  { user: 'me', book: 'Dune', rating: 5, genre: 'Sci-Fi' },
  { user: 'me', book: 'Foundation', rating: 5, genre: 'Sci-Fi' },
  { user: 'me', book: 'Twilight', rating: 1, genre: 'Romance' },
  // twin agrees on everything and also loved Hyperion
  { user: 'twin', book: 'Dune', rating: 5 },
  { user: 'twin', book: 'Foundation', rating: 4 },
  { user: 'twin', book: 'Twilight', rating: 1 },
  { user: 'twin', book: 'Hyperion', rating: 5, genre: 'Sci-Fi' },
  // opposite disagrees on everything and loved a romance
  { user: 'opposite', book: 'Dune', rating: 1 },
  { user: 'opposite', book: 'Twilight', rating: 5 },
  { user: 'opposite', book: 'Pride and Prejudice', rating: 5, genre: 'Romance' },
  // stranger shares no books
  { user: 'stranger', book: 'Cooking 101', rating: 5 },
];

describe('collaborative filtering', () => {
  it('scores identical ratings 1 and opposite ratings 0', () => {
    const me = new Map([['A', 5], ['B', 1]]);
    expect(agreement(me, new Map([['A', 5], ['B', 1]]))).toEqual({ agreement: 1, shared: 2 });
    expect(agreement(me, new Map([['A', 1], ['B', 5]]))).toEqual({ agreement: 0, shared: 2 });
    expect(agreement(me, new Map([['C', 3]]))).toEqual({ agreement: 0, shared: 0 });
  });

  it('keeps readers with similar taste and drops opposite or unrelated readers', () => {
    const neighbours = findNeighbours('me', rows);
    expect(neighbours.map((n) => n.user)).toEqual(['twin']);
    expect(neighbours[0].shared).toBe(3);
  });

  it('trusts a reader who agrees on more books', () => {
    const many = [
      { user: 'me', book: 'A', rating: 5 }, { user: 'me', book: 'B', rating: 4 }, { user: 'me', book: 'C', rating: 3 },
      { user: 'one', book: 'A', rating: 5 },
      { user: 'three', book: 'A', rating: 5 }, { user: 'three', book: 'B', rating: 4 }, { user: 'three', book: 'C', rating: 3 },
    ];
    expect(findNeighbours('me', many).map((n) => n.user)).toEqual(['three', 'one']);
  });

  it('suggests what similar readers loved and never a book already rated', () => {
    const suggestions = suggest('me', rows);
    expect(suggestions).toEqual([
      { book: 'Hyperion', genre: 'Sci-Fi', predictedRating: 5, supporters: 1, reason: 'Loved by 1 reader with taste like yours' },
    ]);
  });

  it('returns nothing for a reader without ratings or neighbours', () => {
    expect(suggest('nobody', rows)).toEqual([]);
    expect(suggest('stranger', rows)).toEqual([]);
  });

  it('leaves out books that neighbours rated poorly', () => {
    const lowRated = [...rows, { user: 'twin', book: 'Bad Book', rating: 2 }];
    expect(suggest('me', lowRated).map((s) => s.book)).not.toContain('Bad Book');
  });
});
