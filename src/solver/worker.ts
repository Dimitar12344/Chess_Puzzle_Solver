/// <reference lib="webworker" />
import { MateSolver, solveMate, type MateResult, type MateProgress } from './mate';
import { chooseReply } from './opponent';
import { gradeTactic, solveTactic, TacticSearch, type BestResult } from './tactics';

export type WorkerRequest =
  | { type: 'solve'; fen: string; maxMoves: number; timeLimitMs: number }
  | { type: 'reply'; fen: string; id: number }
  | { type: 'grade'; fen: string; maxMoves: number; id: number }
  | { type: 'grade-tactic'; fen: string; move: number; id: number }
  | { type: 'best'; fen: string; material: boolean };

export type WorkerMessage =
  | { type: 'progress'; progress: MateProgress }
  | { type: 'result'; result: MateResult }
  | { type: 'reply'; id: number; move: number | null }
  | { type: 'grade'; id: number; length: number; searched: number; maxMoves: number }
  | { type: 'grade-tactic'; id: number; continuation: string[] | null }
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
      post({ type: 'grade-tactic', id: req.id, continuation: gradeTactic(req.fen, req.move) });
      return;
    }
    if (req.type === 'best') {
      const result = req.material ? solveTactic(req.fen) : new TacticSearch().search(req.fen);
      post({ type: 'best', result });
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
