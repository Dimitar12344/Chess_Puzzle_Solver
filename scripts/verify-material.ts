import { Position } from '../src/engine/position';
import { parseMove } from '../src/engine/notation';
import { isMateScore, materialBalance, solveTactic, TacticSearch, WIN_MARGIN } from '../src/solver/tactics';
import { optimalLine } from './material-proof';

export function verifyMaterial(fen: string): boolean {
  const pos = Position.fromFen(fen);
  const start = materialBalance(pos, pos.turn);
  const result = solveTactic(fen);
  const engine = new TacticSearch();
  const search = (depth: number) => engine.search(pos.toFen(), { maxDepth: depth, timeLimitMs: Infinity });
  const deep = search(6);
  if (deep.depth !== 6 || isMateScore(deep.score) || deep.bestUci !== result.bestUci ||
      deep.gain < WIN_MARGIN || Math.abs(result.gain - deep.gain) > 45) return false;
  if (!optimalLine(fen, result.line, result.gain)) return false;
  for (const [i, san] of result.line.entries()) {
    if (i === 2) {
      const next = search(4);
      if (next.best !== san || isMateScore(next.score) || Math.abs(next.score - start - result.gain) > 45) return false;
    }
    const move = parseMove(pos, san);
    if (move === null || !pos.makeMove(move)) return false;
  }
  // Reject a temporary gain that the opponent can force back shortly afterwards.
  const end = search(4);
  if (isMateScore(end.score) || end.gain < -45) return false;
  const { scores, complete } = engine.scoreRootMoves(fen, 6, undefined, Infinity, deep.score - 1);
  return complete && scores[0].uci === deep.bestUci && scores[0].score === deep.score &&
    scores[1].score < deep.score;
}
