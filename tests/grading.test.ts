import { describe, expect, it } from 'vitest';
import { parseMove } from '../src/engine/notation';
import { Position } from '../src/engine/position';
import { MateSolver } from '../src/solver/mate';

// position after the player's move, plus how many of their moves remain counting that one
function check(fen: string, moves: string[], movesLeft: number): boolean | null {
  const pos = Position.fromFen(fen);
  for (const m of moves) pos.makeMove(parseMove(pos, m)!);
  return new MateSolver().stillMates(pos.toFen(), movesLeft);
}

const SMOTHERED = '5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1';
const PHILIDOR = '5r1k/6pp/8/6N1/2Q5/8/8/6K1 w - - 0 1';

describe('move grading', () => {
  it('accepts the key move of a mate in 2', () => {
    expect(check(SMOTHERED, ['Qg8+'], 2)).toBe(true);
  });

  it('rejects a move that lets the mate slip', () => {
    expect(check(SMOTHERED, ['Qc3'], 2)).toBe(false);
    expect(check(SMOTHERED, ['Nf7+'], 2)).toBe(false);
  });

  it('accepts the finishing mate', () => {
    expect(check(SMOTHERED, ['Qg8+', 'Rxg8', 'Nf7#'], 1)).toBe(true);
  });

  it('grades each step of a longer puzzle', () => {
    expect(check(PHILIDOR, ['Nf7+'], 4)).toBe(true);
    expect(check(PHILIDOR, ['Nf7+', 'Kg8', 'Nh6+'], 3)).toBe(true);
    // a random queen move gives the mate away
    expect(check(PHILIDOR, ['Qc3'], 4)).toBe(false);
  });

  it('accepts a different winning move than the book line', () => {
    // two rooks: both Ra8# and Rb8# mate, and both should be marked correct
    expect(check('6k1/5ppp/8/8/8/8/8/RR4K1 w - - 0 1', ['Rb8#'], 1)).toBe(true);
    expect(check('6k1/5ppp/8/8/8/8/8/RR4K1 w - - 0 1', ['Ra8#'], 1)).toBe(true);
  });
});
