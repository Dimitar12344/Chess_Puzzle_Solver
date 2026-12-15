import { BISHOP, KNIGHT, PAWN, moveTo, onBoard, pieceColor, pieceType } from '../engine/constants';
import { toUci } from '../engine/notation';
import { Position } from '../engine/position';
import { MateSolver } from './mate';

// Picks a reply for the computer side. It looks for its own quick mate first,
// then avoids getting mated for as long as it can, then falls back to a short
// material search so it still plays sensibly in normal positions.

const VALUE = [0, 100, 320, 330, 500, 900, 0];
const MATE = 100_000;

export interface OpponentOptions {
  mateDepth?: number;
  searchDepth?: number;
  timeLimitMs?: number;
}

export function chooseReply(fen: string, opts: OpponentOptions = {}): number | null {
  const mateDepth = opts.mateDepth ?? 3;
  const searchDepth = opts.searchDepth ?? 3;
  const deadline = performance.now() + (opts.timeLimitMs ?? 3000);
  const pos = Position.fromFen(fen);
  const moves = pos.legalMoves();
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  const solver = new MateSolver();

  // 1. our own forced mate
  const ours = solver.solve(fen, { maxMoves: mateDepth, timeLimitMs: 1000 });
  if (ours.status === 'mate') {
    const m = moves.find((x) => toUci(x) === ours.keyUci[0]);
    if (m !== undefined) return m;
  }

  // 2. how fast can the other side mate after each reply? 0 = not within mateDepth
  const scored = moves.map((m) => {
    pos.makeMove(m);
    const fenAfter = pos.toFen();
    pos.unmakeMove();
    const left = Math.max(200, deadline - performance.now());
    const r = solver.solve(fenAfter, { maxMoves: mateDepth, timeLimitMs: left / moves.length });
    return { m, mateIn: r.status === 'mate' ? r.mateIn : 0 };
  });
  const safe = scored.filter((s) => s.mateIn === 0).map((s) => s.m);
  if (safe.length === 0) {
    // every move loses: hold out as long as possible
    scored.sort((a, b) => b.mateIn - a.mateIn);
    return scored[0].m;
  }

  // 3. among moves that don't walk into mate, play the best by material
  let best = safe[0];
  let bestScore = -Infinity;
  for (const m of order(pos, safe)) {
    pos.makeMove(m);
    const score = -negamax(pos, searchDepth - 1, -Infinity, -bestScore, deadline);
    pos.unmakeMove();
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
    if (performance.now() > deadline) break;
  }
  return best;
}

function negamax(pos: Position, depth: number, alpha: number, beta: number, deadline: number): number {
  if (depth <= 0 || performance.now() > deadline) return evaluate(pos);
  const moves = pos.legalMoves();
  if (moves.length === 0) return pos.inCheck() ? -MATE - depth : 0;
  for (const m of order(pos, moves)) {
    pos.makeMove(m);
    const score = -negamax(pos, depth - 1, -beta, -alpha, deadline);
    pos.unmakeMove();
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

// material plus a little bonus for central pieces, from the side to move's view
function evaluate(pos: Position): number {
  let score = 0;
  for (let sq = 0; sq < 128; sq++) {
    if (!onBoard(sq)) continue;
    const pc = pos.board[sq];
    if (!pc) continue;
    const t = pieceType(pc);
    const file = sq & 7;
    const rank = sq >> 4;
    let v = VALUE[t];
    if (t === KNIGHT || t === BISHOP || t === PAWN) v += 12 - 3 * (Math.abs(3.5 - file) + Math.abs(3.5 - rank));
    score += pieceColor(pc) === pos.turn ? v : -v;
  }
  return score;
}

// captures of valuable pieces first, which makes the pruning work
function order(pos: Position, moves: number[]): number[] {
  return [...moves].sort((a, b) => victim(pos, b) - victim(pos, a));
}

function victim(pos: Position, m: number): number {
  return VALUE[pieceType(pos.board[moveTo(m)])];
}

