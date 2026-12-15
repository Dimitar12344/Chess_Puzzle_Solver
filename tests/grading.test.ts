import { describe, expect, it } from 'vitest';
import { parseMove } from '../src/engine/notation';
import { Position } from '../src/engine/position';
import { MateSolver } from '../src/solver/mate';

// length of the forced mate after the player's last move, counting that move; 0 = none
function mateAfter(fen: string, moves: string[], maxMoves = 5): number {
  const pos = Position.fromFen(fen);
  for (const m of moves) pos.makeMove(parseMove(pos, m)!);
  return new MateSolver().mateAfterMove(pos.toFen(), maxMoves).length;
}

const SMOTHERED = '5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1';
const PHILIDOR = '5r1k/6pp/8/6N1/2Q5/8/8/6K1 w - - 0 1';

describe('move grading', () => {
  it('measures the key move of a mate in 2', () => {
    expect(mateAfter(SMOTHERED, ['Qg8+'])).toBe(2);
  });

  it('distinguishes a slower forced mate from the advertised mate in two', () => {
    // Nf7+ is not the fastest, but it leads to the Philidor mate in 4
    expect(mateAfter(SMOTHERED, ['Nf7+'], 2)).toBe(0);
    expect(mateAfter(SMOTHERED, ['Nf7+'])).toBe(4);
  });

  it('rejects a move that lets the mate slip', () => {
    expect(mateAfter(SMOTHERED, ['Qc3'])).toBe(0);
  });

  it('counts down along the main line', () => {
    expect(mateAfter(PHILIDOR, ['Nf7+'])).toBe(4);
    expect(mateAfter(PHILIDOR, ['Nf7+', 'Kg8', 'Nh6+'])).toBe(3);
    expect(mateAfter(SMOTHERED, ['Qg8+', 'Rxg8', 'Nf7#'])).toBe(1);
  });

  it('accepts every mating move when there is more than one', () => {
    const TWO_ROOKS = '6k1/5ppp/8/8/8/8/8/RR4K1 w - - 0 1';
    expect(mateAfter(TWO_ROOKS, ['Ra8#'])).toBe(1);
    expect(mateAfter(TWO_ROOKS, ['Rb8#'])).toBe(1);
  });

  it('reports how far it searched when there is no mate', () => {
    const pos = Position.fromFen(SMOTHERED);
    pos.makeMove(parseMove(pos, 'Qc3')!);
    const r = new MateSolver().mateAfterMove(pos.toFen(), 3);
    expect(r).toEqual({ length: 0, searched: 3 });
  });
});
