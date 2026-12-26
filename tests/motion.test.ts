import { expect, test } from 'vitest';
import { parseSquare as sq } from '../src/engine/constants';
import { parseMove } from '../src/engine/notation';
import { Position } from '../src/engine/position';
import { motionPlan } from '../src/ui/motion';

function plan(fen: string, san: string, reverse = false) {
  const move = parseMove(Position.fromFen(fen), san);
  if (move === null) throw Error(san);
  return motionPlan({ move, reverse });
}

test('castling slides both pieces and reverses both in history', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  expect(plan(fen, 'O-O').paths).toEqual([
    { from: sq('e1'), to: sq('g1') }, { from: sq('h1'), to: sq('f1') },
  ]);
  expect(plan(fen, 'O-O-O', true).paths).toEqual([
    { from: sq('c1'), to: sq('e1') }, { from: sq('d1'), to: sq('a1') },
  ]);
});

test('en passant fades the pawn on its own square', () => {
  const fen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2';
  expect(plan(fen, 'exd6').captured).toBe(sq('d5'));
  expect(plan(fen, 'exd6', true).captured).toBe(sq('d5'));
});

test('promotion capture replaces the moving pawn at the end of the path', () => {
  const fen = '4k2r/6P1/8/8/8/8/8/4K3 w - - 0 1';
  expect(plan(fen, 'gxh8=Q+')).toEqual({
    paths: [{ from: sq('g7'), to: sq('h8') }], captured: sq('h8'),
  });
});
