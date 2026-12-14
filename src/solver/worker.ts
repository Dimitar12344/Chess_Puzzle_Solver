/// <reference lib="webworker" />
import { solveMate, type MateResult, type MateProgress } from './mate';

export interface SolveRequest {
  fen: string;
  maxMoves: number;
  timeLimitMs: number;
}

export type WorkerMessage =
  | { type: 'progress'; progress: MateProgress }
  | { type: 'result'; result: MateResult }
  | { type: 'error'; message: string };

/** Runs the solver off the main thread so the UI stays responsive during long searches. */
self.onmessage = (e: MessageEvent<SolveRequest>) => {
  const { fen, maxMoves, timeLimitMs } = e.data;
  const post = (msg: WorkerMessage) => self.postMessage(msg);
  try {
    const result = solveMate(fen, {
      maxMoves,
      timeLimitMs,
      findAllKeys: true,
      onProgress: (progress) => post({ type: 'progress', progress }),
    });
    post({ type: 'result', result });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
