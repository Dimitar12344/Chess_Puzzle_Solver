import { describe, expect, it } from 'vitest';
import { KNIGHT, parseSquare as sq } from '../src/engine/constants';
import { toSan } from '../src/engine/notation';
import { Position } from '../src/engine/position';
import { findMove, targetsFrom } from '../src/ui/interaction';

describe('board interaction', () => {
  it('lists only legal target squares for a piece', () => {
    const pos = Position.fromFen('5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1');
    const knight = targetsFrom(pos, sq('h6')).sort();
    expect(knight).toEqual([sq('f5'), sq('f7'), sq('g4'), sq('g8')].sort());
    // black piece on white's turn
    expect(targetsFrom(pos, sq('f8'))).toEqual([]);
  });

  it('turns a drag into the matching move', () => {
    const pos = Position.fromFen('5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1');
    const m = findMove(pos, sq('c4'), sq('g8'))!;
    expect(toSan(pos, m)).toBe('Qg8+');
    expect(findMove(pos, sq('c4'), sq('d6'))).toBeNull();
  });

  it('promotes to a queen by default', () => {
    const pos = Position.fromFen('8/4P3/8/8/8/8/k7/7K w - - 0 1');
    expect(toSan(pos, findMove(pos, sq('e7'), sq('e8'))!)).toBe('e8=Q');
  });

  it('allows the checking knight promotion in the material puzzle', () => {
    const pos = Position.fromFen('6B1/p7/2k2q2/2Pp4/2P5/1K1pP3/2pPQ3/8 b - - 0 3');
    const m = findMove(pos, sq('c2'), sq('c1'), KNIGHT)!;
    expect(toSan(pos, m)).toBe('c1=N+');
  });

  it('handles castling by dragging the king two squares', () => {
    const pos = Position.fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(toSan(pos, findMove(pos, sq('e1'), sq('g1'))!)).toBe('O-O');
  });

  it('detects mate after the played solution', () => {
    const pos = Position.fromFen('5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1');
    for (const [f, t] of [['c4', 'g8'], ['f8', 'g8'], ['h6', 'f7']]) pos.makeMove(findMove(pos, sq(f), sq(t))!);
    expect(pos.isCheckmate()).toBe(true);
  });
});
