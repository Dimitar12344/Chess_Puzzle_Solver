/// <reference lib="webworker" />
import { MateSolver, solveMate, type MateResult, type MateProgress } from './mate';
import { chooseReply } from './opponent';
import { TACTIC_DEPTH, TacticSearch, type BestResult } from './tactics';

export type WorkerRequest =
  | { type: 'solve'; fen: string; maxMoves: number; timeLimitMs: number }
  | { type: 'reply'; fen: string; id: number }
  | { type: 'grade'; fen: string; maxMoves: number; id: number }
  | { type: 'grade-tactic'; fen: string; uci: string; id: number }
  | { type: 'best'; fen: string; timeLimitMs: number };

export type WorkerMessage =
  | { type: 'progress'; progress: MateProgress }
  | { type: 'result'; result: MateResult }
  | { type: 'reply'; id: number; move: number | null }
  | { type: 'grade'; id: number; length: number; searched: number; maxMoves: number }
  // played: score of the move you made; best: score of the best move; both for the side that moved
  | { type: 'grade-tactic'; id: number; played: number | null; best: number | null; bestSan: string }
  | { type: 'best'; result: BestResult }
  | { type: 'error'; message: string };

const post = (msg: WorkerMessage) => self.postMessage(msg);

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  try {
    if (req.type === 'grade') {
      const r = new MateSolver().mateAfterMove(req.fen, req.maxMoves);
      post({ type: 'grade', id: req.id, maxMoves: req.maxMoves, ...r });
      return;
    }
    if (req.type === 'grade-tactic') {
      const search = new TacticSearch();
      const { scores, complete } = search.scoreRootMoves(req.fen, TACTIC_DEPTH, undefined, 4000);
      const played = scores.find((x) => x.uci === req.uci);
      const best = complete ? scores[0] : undefined;
      const bestSan = best ? new TacticSearch().search(req.fen, { maxDepth: TACTIC_DEPTH, timeLimitMs: 1500 }).best : '';
      post({ type: 'grade-tactic', id: req.id, played: played?.score ?? null, best: best?.score ?? null, bestSan });
      return;
    }
    if (req.type === 'best') {
      post({ type: 'best', result: new TacticSearch().search(req.fen, { maxDepth: 10, timeLimitMs: req.timeLimitMs }) });
      return;
    }
    if (req.type === 'reply') {
      post({ type: 'reply', id: req.id, move: chooseReply(req.fen) });
      return;
    }
    const result = solveMate(req.fen, {
      maxMoves: req.maxMoves,
      timeLimitMs: req.timeLimitMs,
      findAllKeys: true,
      onProgress: (progress) => post({ type: 'progress', progress }),
    });
    post({ type: 'result', result });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
