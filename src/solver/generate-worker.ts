import { dailyCandidates } from './daily';
import { candidates, type Mode } from './generate';
import { Uci, agrees } from './uci';
import { Position } from '../engine/position';
import { parseMove, toUci } from '../engine/notation';

interface Request { date?: string; mode: Mode; excluded: string[]; engineUrl: string }
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  const fish = new Worker(data.engineUrl);
  const engine = new Uci(cmd => fish.postMessage(cmd));
  fish.onmessage = e => engine.receive(String(e.data));
  fish.onerror = () => engine.abort(Error('Unable to start Stockfish.'));
  try {
    await engine.init();
    self.postMessage({ status: 'Looking for a unique solution…' });
    const pool = data.date ? dailyCandidates(data.date) : candidates(data.mode, new Set(data.excluded));
    for (const item of pool) {
      const { puzzle, key, line } = item;
      self.postMessage({ status: 'Checking the position with Stockfish…' });
      const analysis = await engine.analyse(puzzle.fen, 12);
      if (!agrees(analysis, key, puzzle.mateIn)) continue;
      if (puzzle.kind === 'material') {
        const pos = Position.fromFen(puzzle.fen);
        for (const move of line.slice(0, 2)) pos.makeMove(parseMove(pos, move)!);
        const next = await engine.analyse(pos.toFen(), 12);
        if (!agrees(next, toUci(parseMove(pos, line[2])!))) continue;
        for (const move of line.slice(2)) pos.makeMove(parseMove(pos, move)!);
        const end = await engine.analyse(pos.toFen(), 12);
        if (end.unit !== 'cp' || end.score <= 0) continue;
      }
      self.postMessage({ puzzle, score: item.score });
      return;
    }
  } catch {
    self.postMessage({ error: 'Stockfish could not verify a puzzle. Please retry.' });
  } finally { fish.terminate(); }
};
