import { describe, expect, it } from 'vitest';
import { Position, START_FEN } from '../src/engine/position';
import { perft } from '../src/engine/perft';

// Reference counts from https://www.chessprogramming.org/Perft_Results
const CASES: [string, string, number, number][] = [
  ['start position', START_FEN, 4, 197_281],
  ['kiwipete (castling, pins, en passant)', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97_862],
  ['position 3 (en passant edge cases)', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674_624],
  ['position 4 (promotions)', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422_333],
  ['position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62_379],
];

describe('move generator (perft)', () => {
  for (const [name, fen, depth, nodes] of CASES) {
    it(`${name}: perft(${depth}) = ${nodes}`, () => {
      expect(perft(Position.fromFen(fen), depth)).toBe(nodes);
    });
  }

  it('make/unmake restores the position and hash exactly', () => {
    const pos = Position.fromFen(CASES[1][1]);
    const fen = pos.toFen();
    const [lo, hi] = [pos.hashLo, pos.hashHi];
    perft(pos, 3);
    expect(pos.toFen()).toBe(fen);
    expect([pos.hashLo, pos.hashHi]).toEqual([lo, hi]);
  });
});
