import { Position } from '../engine/position';
import { parseMove } from '../engine/notation';
import type { Puzzle } from '../ui/puzzles';

export function estimateLine(p: Puzzle, result: { line: string[]; nodes: number }): number {
  const pos = Position.fromFen(p.fen);
  if (!result.line.length) throw Error(p.fen);
  let choices = 0, quiet = 0, replies = 0;
  for (const [i, san] of result.line.entries()) {
    if (i % 2 === 0) {
      choices += Math.log2(pos.legalMoves().length);
      if (!/[+#x]/.test(san)) quiet++;
    }
    const move = parseMove(pos, san);
    if (move === null || !pos.makeMove(move)) throw Error(p.fen);
    if (!i) replies = pos.legalMoves().length;
  }
  // Depth dominates. Non-forcing moves, more candidates and more defences add difficulty.
  const depth = Math.ceil(result.line.length / 2);
  if (p.mateIn === 1) return Math.round(10 * choices + Math.log2(result.nodes + 1));
  const base = p.mateIn ? 100 * (depth - 1) : 125 + 45 * (depth - 1);
  return Math.round(base + 3 * choices + 18 * quiet + 5 * Math.log2(replies + 1) + Math.log2(result.nodes + 1));
}
