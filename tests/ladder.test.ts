import { expect, it } from 'vitest';
import { PUZZLES, rating, tier } from '../src/ui/puzzles';
import { difficulty } from '../src/ui/difficulty';

it('ranks unique positions from the introductory mate to expert challenges', () => {
  const scores = PUZZLES.map(p => difficulty[p.fen]);
  expect(new Set(PUZZLES.map(p => p.fen.split(' ')[0])).size).toBe(PUZZLES.length);
  expect(scores.every(Number.isFinite)).toBe(true);
  expect(scores).toEqual([...scores].sort((a, b) => a - b));
  expect(PUZZLES[0].name).toBe('Back-rank mate');
  expect(PUZZLES.at(-1)?.mateIn).toBe(4);
  expect([...new Set(PUZZLES.map(tier))]).toEqual(['Beginner', 'Easy', 'Intermediate', 'Advanced', 'Expert']);
});

it('uses all half-points from 0 to 10 in ascending order', () => {
  const ratings = PUZZLES.map(rating);
  expect(ratings).toEqual([...ratings].sort((a, b) => a - b));
  expect([...new Set(ratings)]).toEqual(Array.from({ length: 21 }, (_, i) => i / 2));
});
