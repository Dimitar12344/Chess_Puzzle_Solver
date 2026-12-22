// A single sequential UCI session, shared by the browser and the offline audit.
export interface Analysis {
  best: string;
  depth: number;
  score: number;
  unit: 'mate' | 'cp';
}

export function parseAnalysis(lines: string[]): Analysis {
  const best = lines.at(-1)?.match(/^bestmove ([a-h][1-8][a-h][1-8][qrbn]?)\b/)?.[1];
  for (const line of [...lines].reverse()) {
    if (!best || !line.startsWith('info depth ') || /upperbound|lowerbound/.test(line)) continue;
    const score = line.match(/\bscore (mate|cp) (-?\d+)\b/);
    const depth = line.match(/\bdepth (\d+)/);
    if (score && depth && line.match(/\bpv (\S+)/)?.[1] === best) {
      return { best, depth: +depth[1], unit: score[1] as Analysis['unit'], score: +score[2] };
    }
  }
  throw Error('Missing a matching Stockfish score and principal variation.');
}

export class Uci {
  private pending?: { until: string; lines: string[]; done: (s: string[]) => void; fail: (e: Error) => void };
  constructor(private send: (command: string) => void) {}

  receive(data: string): void {
    for (const raw of data.split(/\r?\n/)) {
      const line = raw.trim();
      const request = this.pending;
      if (!request) continue;
      request.lines.push(line);
      if (line.startsWith(request.until)) request.done(request.lines);
    }
  }

  abort(reason: Error): void { this.pending?.fail(reason); }

  private command(command: string, until: string): Promise<string[]> {
    if (this.pending) throw Error('Stockfish is busy.');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.abort(Error('Stockfish timed out.')), 30000);
      const clear = () => { clearTimeout(timer); this.pending = undefined; };
      this.pending = { until, lines: [], done: lines => { clear(); resolve(lines); },
        fail: e => { clear(); reject(e); } };
      try { this.send(command); } catch (e) { clear(); reject(e); }
    });
  }

  async init(): Promise<string> {
    const lines = await this.command('uci', 'uciok');
    const name = lines.find(l => l.startsWith('id name '))?.slice(8);
    if (!name?.includes('Stockfish')) throw Error('Unexpected engine identity.');
    this.send('setoption name Threads value 1');
    this.send('setoption name Hash value 16');
    await this.command('isready', 'readyok');
    return name;
  }

  async analyse(fen: string, depth: number): Promise<Analysis> {
    this.send('ucinewgame');
    await this.command('isready', 'readyok');
    this.send('position fen ' + fen);
    return parseAnalysis(await this.command('go depth ' + depth, 'bestmove '));
  }
}

export function agrees(analysis: Analysis, key: string, mateIn?: number): boolean {
  if (analysis.best !== key) return false;
  return mateIn !== undefined
    ? analysis.unit === 'mate' && analysis.score === mateIn
    : analysis.unit === 'cp' && analysis.score > 0;
}
