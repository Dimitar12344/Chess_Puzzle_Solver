// Builds random positions and keeps the ones where exactly one move wins
// material: the best move nets at least MIN_GAIN, and every other move is at
// least MARGIN worse. No forced mates (those are in the mate puzzles).
// Usage: npm run tactics   (writes src/ui/generated-tactics.ts)
import { verifyMaterial } from './verify-material';
import { writeFileSync } from 'node:fs';
import { isCapture } from '../src/engine/constants';
import { Position } from '../src/engine/position';
import { solveMate } from '../src/solver/mate';
import { TACTIC_DEPTH, TacticSearch, solveTactic, isMateScore, materialBalance } from '../src/solver/tactics';

const WANT = 208;
const MIN_GAIN = 200;
const MARGIN = 200;
const MAX_ATTEMPTS = 300_000;

let seed = 1215;
function rand(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

const WHITE_SETS = ['N', 'B', 'R', 'Q', 'RN', 'RB', 'NB', 'NN'];
const BLACK_SETS = ['n', 'b', 'r', 'q', 'rn', 'rb', 'nb', 'nn'];
const ALL = Array.from({ length: 64 }, (_, i) => i);

function randomFen(): string {
  const board: (string | null)[] = Array(64).fill(null);
  const put = (p: string, squares: number[]) => {
    const free = squares.filter((s) => !board[s]);
    if (free.length) board[pick(free)] = p;
  };
  put('K', ALL.filter((s) => s >> 3 <= 2));
  put('k', ALL.filter((s) => s >> 3 >= 5));
  for (const p of pick(WHITE_SETS)) put(p, ALL);
  for (const p of pick(BLACK_SETS)) put(p, ALL);
  for (let i = int(1, 4); i > 0; i--) put('P', ALL.filter((s) => s >= 8 && s < 48));
  for (let i = int(1, 4); i > 0; i--) put('p', ALL.filter((s) => s >= 16 && s < 56));

  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '';
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = board[r * 8 + f];
      if (!p) {
        empty++;
        continue;
      }
      if (empty) row += empty;
      empty = 0;
      row += p;
    }
    rows.push(row + (empty || ''));
  }
  return `${rows.join('/')} w - - 0 1`;
}

function flipColors(fen: string): string {
  const swapped = fen
    .split(' ')[0]
    .split('/')
    .reverse()
    .map((row) => [...row].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(''))
    .join('/');
  return `${swapped} b - - 0 1`;
}

// name the tactic from what the key move does
function nameFor(key: number, line: string[]): string {
  const san = line[0];
  const pieceName: Record<string, string> = { N: 'Knight', B: 'Bishop', R: 'Rook', Q: 'Queen', K: 'King' };
  const piece = pieceName[san[0]] ?? 'Pawn';
  if (san.includes('+') && line.length >= 3 && line[2].includes('x')) {
    return piece === 'Knight' ? 'Knight fork' : `${piece} check wins material`;
  }
  if (line.length >= 3 && line[2].includes('x')) return isCapture(key) ? `${piece} trade wins material` : `${piece} attack wins material`;
  if (isCapture(key)) return `${piece} capture wins material`;
  if (san.includes('+')) return `${piece} check wins material`;
  return `Quiet ${piece.toLowerCase()} move wins material`;
}

interface Found {
  name: string;
  fen: string;
  gain: number;
}

const found: Found[] = [];
const seen = new Set<string>();
const search = new TacticSearch();
const t0 = Date.now();

for (let attempt = 0; attempt < MAX_ATTEMPTS && found.length < WANT; attempt++) {
  let fen = randomFen();
  let pos: Position;
  try {
    pos = Position.fromFen(fen);
  } catch {
    continue;
  }
  if (pos.inCheck() || pos.legalMoves().length < 6) continue;
  // the position should start roughly level, so the win comes from the tactic
  const balance = materialBalance(pos, pos.turn);
  if (Math.abs(balance) > 200) continue;

  // one move has to stand clearly above the rest
  const { scores, complete } = search.scoreRootMoves(fen, TACTIC_DEPTH, undefined, 2500);
  if (!complete || scores.length < 2) continue;
  const [best, second] = scores;
  if (isMateScore(best.score)) continue;
  const gain = best.score - balance;
  if (gain < MIN_GAIN || best.score - second.score < MARGIN) continue;
  // skip anything that is also a forced mate
  if (solveMate(fen, { maxMoves: 3, timeLimitMs: 500 }).status === 'mate') continue;

  // not a plain hanging piece: grabbing material greedily (a 1-move look plus captures)
  // must not already find the same win
  const shallow = search.scoreRootMoves(fen, 1, undefined, 500).scores[0];
  if (shallow && shallow.uci === best.uci && shallow.score >= best.score - 100) continue;

  const deep = search.search(fen, { maxDepth: TACTIC_DEPTH + 2, timeLimitMs: 2000 });
  if (deep.bestUci !== best.uci) continue; // deeper look disagrees; not a clean puzzle

  const name = nameFor(best.move, deep.line);
  if (rand() < 0.35) fen = flipColors(fen);
  const key = fen.split(' ')[0];
  if (seen.has(key) || !verifyMaterial(fen)) continue;
  seen.add(key);
  found.push({ name, fen, gain: solveTactic(fen).gain });
  console.log(
    `${String(found.length).padStart(3)}  +${Math.round(gain / 100)}  ${deep.best.padEnd(7)} ${name.padEnd(26)} ${fen}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`,
  );
}

found.sort((a, b) => a.gain - b.gain);
const body = found
  .map((p) => `  { name: ${JSON.stringify(p.name)}, kind: 'material', target: ${p.gain}, fen: ${JSON.stringify(p.fen)} },`)
  .join('\n');
writeFileSync(
  new URL('../src/ui/generated-tactics.ts', import.meta.url),
  `// Generated by scripts/generate-tactics.ts. In each, exactly one move wins material.\nimport type { Puzzle } from './puzzles';\n\nexport const TACTICS: Puzzle[] = [\n${body}\n];\n`,
);
console.log(`\nwrote ${found.length} puzzles in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
