import { isCapture, movePromotion } from '../src/engine/constants';
import { Position } from '../src/engine/position';
import { parseMove } from '../src/engine/notation';
import { materialBalance } from '../src/solver/tactics';

// Independent fixed-horizon minimax. Count actual material only, without positional bonuses.
function minimax(pos: Position, depth: number, alpha: number, beta: number): number {
  if (pos.isInsufficientMaterial()) return 0;
  if (depth === 0 && pos.hasLegalMove()) return materialBalance(pos, pos.turn);
  const moves = pos.legalMoves();
  if (!moves.length) return pos.inCheck() ? -100000 : 0;
  const priority = (move: number) => Number(isCapture(move)) + movePromotion(move);
  moves.sort((a, b) => priority(b) - priority(a));
  for (const move of moves) {
    pos.makeMove(move);
    const score = -minimax(pos, depth - 1, -beta, -alpha);
    pos.unmakeMove();
    alpha = Math.max(alpha, score);
    if (alpha >= beta) break;
  }
  return alpha;
}

// A displayed line must achieve the optimal secured balance at every turn,
// including the opponent's strongest reply. Only use for short lines.
export function optimalLine(fen: string, line: string[], gain: number): boolean {
  const pos = Position.fromFen(fen);
  let target = materialBalance(pos, pos.turn) + gain;
  if (target <= 0 || line.length > 4 || line.length % 2 !== 0) return false;
  for (const [i, san] of line.entries()) {
    if (minimax(pos, line.length - i, target - 1, target + 1) !== target) return false;
    const move = parseMove(pos, san);
    if (move === null || !pos.makeMove(move)) return false;
    target = -target;
  }
  return pos.hasLegalMove() && !pos.isInsufficientMaterial() && materialBalance(pos, pos.turn) === target;
}
