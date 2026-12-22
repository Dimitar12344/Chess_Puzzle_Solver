import { expect, test } from 'vitest';
import { candidates } from '../src/solver/generate';
import { solveMate } from '../src/solver/mate';
import { agrees, parseAnalysis, Uci } from '../src/solver/uci';
import { optimalLine } from '../scripts/material-proof';

function seeded() {
  let seed = 121;
  return () => (seed = seed * 16807 % 2147483647) / 2147483647;
}

for (const mode of ['short', 'long'] as const) {
  test(mode + ' has one shortest key and skips seen positions', () => {
    const excluded = new Set<string>();
    const item = candidates(mode, excluded, seeded()).next().value!;
    const depth = mode === 'short' ? 1 : 2;
    const proof = solveMate(item.puzzle.fen, { maxMoves: depth, findAllKeys: true });
    expect(proof.mateIn).toBe(depth);
    expect(proof.keyUci).toEqual([item.key]);
    const second = candidates(mode, excluded, seeded()).next().value!;
    expect(second.puzzle.fen.split(' ')[0]).not.toBe(item.puzzle.fen.split(' ')[0]);
  });
}

test('material line survives the independent material proof', () => {
  const item = candidates('material', new Set(), seeded()).next().value!;
  expect(item.puzzle.target).toBeGreaterThan(0);
  expect(optimalLine(item.puzzle.fen, item.line, item.puzzle.target!)).toBeTruthy();
});

test('only an exact score for the selected move can confirm a puzzle', () => {
  const best = 'bestmove b1c3 ponder g8f6';
  expect(() => parseAnalysis(['info depth 12 score cp 25 lowerbound pv b1c3', best])).toThrow();
  expect(() => parseAnalysis(['info depth 12 score cp 25 pv g1f3', best])).toThrow();
  const result = parseAnalysis(['info depth 12 score mate 2 pv b1c3 g8f6', best]);
  expect(agrees(result, 'b1c3', 2)).toBe(true);
  expect(agrees(result, 'b1c3', 1)).toBe(false);
  expect(agrees(result, 'g1f3', 2)).toBe(false);
  expect(agrees({ ...result, unit: 'cp', score: -10 }, 'b1c3')).toBe(false);
});

test('failed engine startup rejects verification', async () => {
  const fish = new Uci(() => {});
  const ready = fish.init();
  fish.abort(Error('offline'));
  await expect(ready).rejects.toThrow('offline');
});
