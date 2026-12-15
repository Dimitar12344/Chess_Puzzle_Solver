import { QUEEN, moveFrom, movePromotion, moveTo } from '../engine/constants';
import { Position } from '../engine/position';

export function targetsFrom(pos: Position, from: number): number[] {
  const out = new Set<number>();
  for (const m of pos.legalMoves()) if (moveFrom(m) === from) out.add(moveTo(m));
  return [...out];
}

// promotions default to a queen
export function findMove(pos: Position, from: number, to: number, promotion = QUEEN): number | null {
  const moves = pos.legalMoves().filter((m) => moveFrom(m) === from && moveTo(m) === to);
  if (moves.length === 0) return null;
  return moves.find((m) => !movePromotion(m) || movePromotion(m) === promotion) ?? null;
}
