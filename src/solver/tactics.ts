import { BISHOP, Color, KNIGHT, PAWN, isCapture, movePromotion, moveFrom, moveTo, onBoard, pieceColor, pieceType } from '../engine/constants';
import { toSan, toUci } from '../engine/notation';
import { Position } from '../engine/position';

// Best-move search for positions without a forced mate: alpha-beta with
// iterative deepening, a capture-only quiescence search so it doesn't stop in
// the middle of an exchange, and a one-ply extension when in check.

export const VALUE = [0, 100, 320, 330, 500, 900, 0];
export const MATE = 100_000;
// depth used for win-material puzzles, both when generating and when checking moves
export const TACTIC_DEPTH = 4;

const INF = 1_000_000;
const MAX_PLY = 64;

class Timeout extends Error {}

export interface RootScore {
  move: number;
  uci: string;
  score: number;
}

export interface BestResult {
  status: 'ok' | 'game-over';
  best: string;
  bestUci: string;
  score: number; // centipawns for the side to move
  gain: number; // score minus the material balance before the move
  verdict: string;
  line: string[];
  depth: number;
  nodes: number;
  elapsedMs: number;
}

export function materialBalance(pos: Position, color: Color): number {
  let score = 0;
  for (let sq = 0; sq < 128; sq++) {
    if (!onBoard(sq)) continue;
    const pc = pos.board[sq];
    if (pc) score += pieceColor(pc) === color ? VALUE[pieceType(pc)] : -VALUE[pieceType(pc)];
  }
  return score;
}

// material plus a small bonus for central minor pieces and pawns, for the side to move
export function evaluate(pos: Position): number {
  let score = 0;
  for (let sq = 0; sq < 128; sq++) {
    if (!onBoard(sq)) continue;
    const pc = pos.board[sq];
    if (!pc) continue;
    const t = pieceType(pc);
    let v = VALUE[t];
    if (t === KNIGHT || t === BISHOP || t === PAWN) {
      v += 12 - 3 * (Math.abs(3.5 - (sq & 7)) + Math.abs(3.5 - (sq >> 4)));
    }
    score += pieceColor(pc) === pos.turn ? v : -v;
  }
  return score;
}

export function isMateScore(score: number): boolean {
  return Math.abs(score) >= MATE - MAX_PLY;
}

export function verdict(score: number, gain: number): string {
  if (score >= MATE - MAX_PLY) return `forces mate in ${Math.ceil((MATE - score) / 2)}`;
  if (score <= -(MATE - MAX_PLY)) return 'gets mated, but holds out longest';
  return describeGain(gain);
}

// net material, so a rook-for-queen trade reads as +4 and not "wins a rook"
export function describeGain(gain: number): string {
  if (gain >= 70) return `wins material (+${Math.round(gain / 100)})`;
  if (gain > -70) return 'keeps the balance';
  return 'loses the least material';
}

export function formatScore(score: number): string {
  if (score >= MATE - MAX_PLY) return `#${Math.ceil((MATE - score) / 2)}`;
  if (score <= -(MATE - MAX_PLY)) return `-#${Math.ceil((MATE + score) / 2)}`;
  const p = score / 100;
  return `${p > 0 ? '+' : ''}${p.toFixed(1)}`;
}

export class TacticSearch {
  private pos!: Position;
  private nodes = 0;
  private deadline = Infinity;
  private pvLine: number[][] = [];
  private prevPv: number[] = [];

  search(fen: string, opts: { maxDepth?: number; timeLimitMs?: number } = {}): BestResult {
    const maxDepth = opts.maxDepth ?? 8;
    const start = performance.now();
    this.reset(fen, opts.timeLimitMs ?? 3000);
    const result: BestResult = {
      status: 'ok', best: '', bestUci: '', score: 0, gain: 0, verdict: '', line: [],
      depth: 0, nodes: 0, elapsedMs: 0,
    };
    const root = this.pos.legalMoves();
    if (root.length === 0) {
      result.status = 'game-over';
      return result;
    }
    const startMaterial = materialBalance(this.pos, this.pos.turn);

    let line: number[] = [root[0]];
    let score = 0;
    for (let d = 1; d <= maxDepth; d++) {
      try {
        score = this.negamax(d, 0, -INF, INF);
        if (this.pvLine[0].length) line = this.pvLine[0];
        this.prevPv = line;
        result.depth = d;
      } catch (e) {
        if (e instanceof Timeout) break;
        throw e;
      }
      if (isMateScore(score)) break;
    }

    // cut the line after the last capture, check or promotion; the quiet moves after it are noise
    const p = Position.fromFen(fen);
    result.bestUci = toUci(line[0]);
    let lastForcing = 0;
    line.forEach((m, i) => {
      const san = toSan(p, m);
      if (isCapture(m) || movePromotion(m) || /[+#]/.test(san)) lastForcing = i;
      result.line.push(san);
      p.makeMove(m);
    });
    result.line = result.line.slice(0, lastForcing + 1);
    result.best = result.line[0];
    result.score = score;
    result.gain = score - startMaterial;
    result.verdict = verdict(score, result.gain);
    result.nodes = this.nodes;
    result.elapsedMs = performance.now() - start;
    return result;
  }

  // Score every root move with a full-width search. Sorted best first.
  scoreRootMoves(
    fen: string,
    depth: number,
    only?: number[],
    timeLimitMs = 3000,
  ): { scores: RootScore[]; complete: boolean } {
    this.reset(fen, timeLimitMs);
    const moves = only ?? this.pos.legalMoves();
    const scores: RootScore[] = [];
    try {
      for (const m of this.order(moves, -1)) {
        this.pos.makeMove(m);
        const score = -this.negamax(depth - 1, 1, -INF, INF);
        this.pos.unmakeMove();
        scores.push({ move: m, uci: toUci(m), score });
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      return { scores: scores.sort((a, b) => b.score - a.score), complete: false };
    }
    return { scores: scores.sort((a, b) => b.score - a.score), complete: true };
  }

  private reset(fen: string, timeLimitMs: number): void {
    this.pos = Position.fromFen(fen);
    this.nodes = 0;
    this.deadline = performance.now() + timeLimitMs;
    this.pvLine = [];
    this.prevPv = [];
  }

  private tick(): void {
    if ((++this.nodes & 1023) === 0 && performance.now() > this.deadline) throw new Timeout();
  }

  private negamax(depth: number, ply: number, alpha: number, beta: number): number {
    this.tick();
    this.pvLine[ply] = [];
    const p = this.pos;
    const inCheck = p.inCheck();
    if (inCheck && ply < 24) depth++;
    if (depth <= 0 || ply >= MAX_PLY) return this.quiesce(alpha, beta, ply);

    let legal = 0;
    for (const m of this.order(p.pseudoMoves(), this.prevPv[ply] ?? -1)) {
      if (!p.makeMove(m)) continue;
      legal++;
      const score = -this.negamax(depth - 1, ply + 1, -beta, -alpha);
      p.unmakeMove();
      if (score > alpha) {
        alpha = score;
        this.pvLine[ply] = [m, ...(this.pvLine[ply + 1] ?? [])];
        if (alpha >= beta) return beta;
      }
    }
    if (legal === 0) return inCheck ? -MATE + ply : 0;
    return alpha;
  }

  private quiesce(alpha: number, beta: number, ply: number): number {
    this.tick();
    this.pvLine[ply] = [];
    const p = this.pos;
    const stand = evaluate(p);
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (ply >= MAX_PLY) return alpha;
    for (const m of this.order(p.pseudoMoves(true), -1)) {
      if (!p.makeMove(m)) continue;
      const score = -this.quiesce(-beta, -alpha, ply + 1);
      p.unmakeMove();
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  // previous best line first, then captures (most valuable victim, cheapest attacker), then promotions
  private order(moves: number[], pvMove: number): number[] {
    const b = this.pos.board;
    const key = (m: number) => {
      if (m === pvMove) return 1e6;
      let s = 0;
      if (isCapture(m)) s += 10 * VALUE[pieceType(b[moveTo(m)])] - VALUE[pieceType(b[moveFrom(m)])] + 1000;
      if (movePromotion(m)) s += 800;
      return s;
    };
    return moves
      .map((m) => ({ m, k: key(m) }))
      .sort((a, c) => c.k - a.k)
      .map((x) => x.m);
  }
}
