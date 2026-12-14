import { describe, expect, it } from 'vitest';
import { FenError, Position, START_FEN } from '../src/engine/position';
import { parseMove, toSan } from '../src/engine/notation';

describe('FEN', () => {
  it('round-trips', () => {
    for (const fen of [START_FEN, 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', '8/8/8/3pP3/8/8/8/k6K w - d6 0 2']) {
      expect(Position.fromFen(fen).toFen()).toBe(fen);
    }
  });

  it.each([
    ['missing king', '8/8/8/8/8/8/8/K7 w - - 0 1'],
    ['short rank', 'k7/8/8/8/8/8/7/K7 w - - 0 1'],
    ['bad side', 'k7/8/8/8/8/8/8/K7 x - - 0 1'],
    ['opponent in check', 'k7/8/8/8/8/8/8/R6K w - - 0 1'],
  ])('rejects %s', (_, fen) => {
    expect(() => Position.fromFen(fen)).toThrow(FenError);
  });

  it('hash matches for the same position reached by different move orders', () => {
    const a = Position.fromFen(START_FEN);
    const b = Position.fromFen(START_FEN);
    for (const m of ['Nf3', 'Nf6', 'Nc3', 'Nc6']) a.makeMove(parseMove(a, m)!);
    for (const m of ['Nc3', 'Nc6', 'Nf3', 'Nf6']) b.makeMove(parseMove(b, m)!);
    expect([a.hashLo, a.hashHi]).toEqual([b.hashLo, b.hashHi]);
    expect(a.hashLo).toBe(Position.fromFen(a.toFen()).hashLo);
  });
});

describe('SAN', () => {
  it('disambiguates, marks check and mate, and handles castling', () => {
    const pos = Position.fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const sans = pos.legalMoves().map((m) => toSan(pos, m));
    expect(sans).toContain('O-O');
    expect(sans).toContain('O-O-O');
    expect(sans).toContain('Rxa8+');

    const knights = Position.fromFen('k7/8/8/8/8/8/8/1N3N1K w - - 0 1');
    expect(knights.legalMoves().map((m) => toSan(knights, m))).toContain('Nbd2');

    const mate = Position.fromFen('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
    expect(toSan(mate, parseMove(mate, 'a1a8')!)).toBe('Ra8#');
  });

  it('formats promotions', () => {
    const pos = Position.fromFen('8/4P3/8/8/8/8/k7/7K w - - 0 1');
    expect(toSan(pos, parseMove(pos, 'e7e8q')!)).toBe('e8=Q');
  });
});

describe('game state', () => {
  it('detects checkmate, stalemate and insufficient material', () => {
    expect(Position.fromFen('R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1').isCheckmate()).toBe(true);
    expect(Position.fromFen('k7/8/1Q6/8/8/8/8/7K b - - 0 1').isStalemate()).toBe(true);
    expect(Position.fromFen('k7/8/8/8/8/8/8/5B1K w - - 0 1').isInsufficientMaterial()).toBe(true);
    expect(Position.fromFen('k7/8/8/8/8/8/8/5R1K w - - 0 1').isInsufficientMaterial()).toBe(false);
  });
});
