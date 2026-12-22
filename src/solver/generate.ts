import { optimalLine } from '../../scripts/material-proof';
import { isCapture } from '../engine/constants';
import { Position, START_FEN } from '../engine/position';
import { parseMove } from '../engine/notation';
import type { Puzzle } from '../ui/puzzles';
import { estimateLine } from './estimate';
import { MateSolver } from './mate';
import { TacticSearch, WIN_MARGIN, isMateScore, materialBalance, solveTactic } from './tactics';

export type Mode = 'short' | 'long' | 'material';
export interface Candidate { puzzle: Puzzle; key: string; score: number; line: string[] }

// Sample positions reached by actual legal play. Prefer captures for tactical endgames.
function* positions(material: boolean, random: () => number) {
  for (;;) {
    const pos = Position.fromFen(START_FEN);
    let pieces = 32;
    for (let ply = 0; ply < 145; ply++) {
      const moves = pos.legalMoves();
      if (moves.length < 1 || pos.halfmove >= 70 || pos.isRepetition() || pos.isInsufficientMaterial()) break;
      if (ply >= 8 && moves.length >= 4 && !pos.inCheck() && (!material || pieces <= 12)) yield pos;
      const captures = moves.filter(isCapture);
      const pool = captures.length && random() < (material ? .85 : .22) ? captures : moves;
      const move = pool[Math.floor(random() * pool.length)];
      if (isCapture(move)) pieces--;
      pos.makeMove(move);
    }
  }
}

// Cheap prefilter before the full search (which also tests quiet alternatives).
function hasCheckingKey(pos: Position, two: boolean): boolean {
  for (const m of pos.legalMoves()) {
    pos.makeMove(m);
    const check = pos.inCheck();
    const replies = check ? pos.legalMoves() : [];
    let possible = check && (two ? replies.length > 0 && replies.length <= 6 : !replies.length);
    if (two && possible) {
      pos.makeMove(replies[0]);
      possible = hasCheckingKey(pos, false);
      pos.unmakeMove();
    }
    pos.unmakeMove();
    if (possible) return true;
  }
  return false;
}

export function* candidates(mode: Mode, excluded: Set<string>, random = Math.random): Generator<Candidate> {
  const mates = new MateSolver();
  const search = new TacticSearch();
  for (const pos of positions(mode === 'material', random)) {
    if (mode !== 'material') {
      const mateIn = mode === 'short' ? 1 : 2;
      if (!hasCheckingKey(pos, mateIn === 2)) continue;
      const fen = pos.toFen();
      if (excluded.has(fen.split(' ')[0])) continue;
      const result = mates.solve(fen, { maxMoves: mateIn, findAllKeys: true, timeLimitMs: 400 });
      if (result.status !== 'mate' || result.mateIn !== mateIn || result.keys.length !== 1) continue;
      const puzzle = { fen, mateIn, name: 'King hunt' };
      excluded.add(fen.split(' ')[0]);
      yield { puzzle, key: result.keyUci[0], line: result.line, score: estimateLine(puzzle, result) };
      continue;
    }
    const start = materialBalance(pos, pos.turn);
    if (Math.abs(start) > 200) continue;
    const fen = pos.toFen();
    if (excluded.has(fen.split(' ')[0])) continue;
    const quick = search.search(fen, { maxDepth: 3, timeLimitMs: 120 });
    if (quick.depth !== 3 || quick.gain < WIN_MARGIN || quick.line.length < 3 || isMateScore(quick.score)) continue;
    const best = search.search(fen, { maxDepth: 4, timeLimitMs: 300 });
    if (best.depth !== 4 || best.bestUci !== quick.bestUci || best.gain < WIN_MARGIN || isMateScore(best.score)) continue;
    const { scores, complete } = search.scoreRootMoves(fen, 4, undefined, 400, best.score - WIN_MARGIN);
    if (!complete || scores[0].uci !== best.bestUci || scores[1].score > best.score - WIN_MARGIN) continue;
    const result = solveTactic(fen);
    if (result.line.length !== 4 || Math.abs(result.gain - best.gain) > 45) continue;
    const replay = pos.clone();
    for (const san of result.line) replay.makeMove(parseMove(replay, san)!);
    const target = materialBalance(replay, pos.turn) - start;
    if (target !== result.gain || target < WIN_MARGIN || !replay.hasLegalMove() || replay.isInsufficientMaterial()) continue;
    if (!optimalLine(fen, result.line, target)) continue;
    const end = search.search(replay.toFen(), { maxDepth: 4, timeLimitMs: 400 });
    if (end.depth !== 4 || end.gain < -45 || isMateScore(end.score)) continue;
    const puzzle: Puzzle = { fen, name: 'Material challenge', kind: 'material', target };
    excluded.add(fen.split(' ')[0]);
    yield { puzzle, key: best.bestUci, score: estimateLine(puzzle, result), line: result.line };
  }
}
