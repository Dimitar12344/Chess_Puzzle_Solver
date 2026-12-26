import { expect, test } from 'vitest';
import { dailyCandidates, hasShortcut } from '../src/solver/daily';
import { dailyDate } from '../src/ui/daily-date';
import { Position } from '../src/engine/position';
import { parseMove } from '../src/engine/notation';
import { PUZZLES } from '../src/ui/puzzles';

test('everyone changes days at Toronto midnight, including during daylight saving', () => {
  expect(dailyDate(new Date('2026-12-26T04:59:59Z'))).toBe('2026-12-25');
  expect(dailyDate(new Date('2026-12-26T05:00:00Z'))).toBe('2026-12-26');
  expect(dailyDate(new Date('2026-07-03T04:00:00Z'))).toBe('2026-07-03');
});

test('the daily sequence is deterministic across sessions', () => {
  const date = '2026-12-26';
  expect(dailyCandidates(date).next().value).toEqual(dailyCandidates(date).next().value);
});

test('a mate in four against best play may still have a shortcut', () => {
  const puzzle = PUZZLES.find(p => p.mateIn === 4)!;
  expect(hasShortcut(Position.fromFen(puzzle.fen))).toBe(true);
});

// Independently enumerate both sides' legal moves, including deliberately bad defenses.
function earlyWin(pos: Position, ply = 0): boolean {
  if (ply === 5) return pos.inCheck() && !pos.hasLegalMove();
  const moves = pos.legalMoves();
  if (!moves.length) return ply % 2 === 1 && pos.inCheck();
  return moves.some(move => {
    pos.makeMove(move);
    const result = earlyWin(pos, ply + 1);
    pos.unmakeMove();
    return result;
  });
}

test('generated positions have a seven-ply solution and no faster finish', () => {
  const layouts = new Set<string>();
  for (const day of [26, 27, 28, 29]) {
    const { puzzle, line } = dailyCandidates('2026-12-' + day).next().value!;
    const pos = Position.fromFen(puzzle.fen);
    expect(earlyWin(pos)).toBe(false);
    expect(line).toHaveLength(7);
    for (const san of line) expect(pos.makeMove(parseMove(pos, san)!)).toBe(true);
    expect(pos.isCheckmate()).toBe(true);
    layouts.add(puzzle.fen.split(' ')[0]);
  }
  expect(layouts.size).toBe(4);
}, 60000);
