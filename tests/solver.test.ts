import { describe, expect, it } from 'vitest';
import { parseMove } from '../src/engine/notation';
import { Position } from '../src/engine/position';
import { solveMate } from '../src/solver/mate';
import { PUZZLES } from '../src/ui/puzzles';

describe('mate solver', () => {
  it('finds mate in 1', () => {
    const r = solveMate('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
    expect(r.status).toBe('mate');
    expect(r.mateIn).toBe(1);
    expect(r.keys).toEqual(['Ra8#']);
  });

  it('solves a smothered mate in 2 and gives the full line', () => {
    const r = solveMate('5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1');
    expect(r.mateIn).toBe(2);
    expect(r.line).toEqual(['Qg8+', 'Rxg8', 'Nf7#']);
  });

  it('lists every defence to the key move', () => {
    const r = solveMate('kbK5/pp6/1P6/8/8/8/8/R7 w - - 0 1');
    expect(r.keys).toEqual(['Ra6']);
    expect(r.variations.every((v) => v.mateIn === 1)).toBe(true);
    expect(r.variations.map((v) => v.defence).sort()).toEqual(['Bc7', 'Bd6', 'Be5', 'Bf4', 'Bg3', 'Bh2', 'bxa6']);
    expect(r.variations.find((v) => v.defence === 'bxa6')!.line).toEqual(['b7#']);
  });

  it('reports the shortest mate, not just any mate', () => {
    // Re8# is mate in 1, even though slower mates also exist.
    const r = solveMate('6k1/5p1p/6pQ/8/8/8/5PPP/4R1K1 w - - 0 1', { maxMoves: 3 });
    expect(r.mateIn).toBe(1);
  });

  it('does not count stalemate as a win', () => {
    // Queen alone cannot mate in 1, and Qb6 stalemates. The solver must not report it.
    const r = solveMate('k7/2Q5/8/8/8/8/8/7K w - - 0 1', { maxMoves: 1 });
    expect(r.status).toBe('none');
  });

  it('flags cooked puzzles with more than one key move', () => {
    const r = solveMate('6k1/5ppp/8/8/8/8/8/RR4K1 w - - 0 1', { findAllKeys: true, maxMoves: 1 });
    expect(r.keys.sort()).toEqual(['Ra8#', 'Rb8#']);
  });

  it('works with black to move', () => {
    const r = solveMate('r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1');
    expect(r.keys).toEqual(['Ra1#']);
  });

  it('returns game-over when there are no legal moves', () => {
    expect(solveMate('R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1').status).toBe('game-over');
  });

  it('stops at the time limit', () => {
    const r = solveMate('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', { maxMoves: 8, timeLimitMs: 200 });
    expect(r.status).toBe('timeout');
    expect(r.elapsedMs).toBeLessThan(1500);
  });

  const matePuzzles = PUZZLES.filter((p) => p.mateIn !== undefined);
  it.each(matePuzzles.map((p) => [p.name, p.fen, p.mateIn!] as const))('solves sample puzzle: %s', (_name, fen, expected) => {
    const r = solveMate(fen, { maxMoves: expected, findAllKeys: true });
    expect(r.status).toBe('mate');
    expect(r.mateIn).toBe(expected);
    expect(r.keys).toHaveLength(1);
    const pos = Position.fromFen(fen);
    expect(r.line).toHaveLength(2 * expected - 1);
    for (const san of r.line) {
      const move = parseMove(pos, san);
      expect(move).not.toBeNull();
      expect(pos.makeMove(move!)).toBe(true);
    }
    expect(pos.isCheckmate()).toBe(true);
  });
});
