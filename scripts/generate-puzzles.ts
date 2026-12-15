// Builds random positions around common mating setups and keeps the ones the
// solver proves are mate in N with exactly one winning first move.
// Usage: npm run puzzles   (writes src/ui/generated-puzzles.ts)
import { writeFileSync } from 'node:fs';
import { Position } from '../src/engine/position';
import { solveMate } from '../src/solver/mate';

// how many to keep for each mate length
const QUOTA: Record<number, number> = { 1: 12, 2: 22, 3: 14, 4: 6 };
const MAX_ATTEMPTS = 400_000;
const TIME_LIMIT_MS = 1500;

let seed = 20261214;
function rand(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

const ATTACK_SETS = [
  'Q', 'Q', 'RR', 'QN', 'QB', 'QR', 'RN', 'RB', 'RBN', 'QNN', 'BBN', 'RRN', 'QBN', 'RNN',
];
const DEFENCE_SETS = ['', '', 'r', 'n', 'b', 'q', 'rn', 'rb', 'rr', 'nb'];
const NAMES: Record<string, string> = { Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };

type Board = (string | null)[]; // index = rank * 8 + file, rank 0 = rank 1

function place(board: Board, piece: string, squares: number[]): boolean {
  const free = squares.filter((s) => board[s] === null);
  if (free.length === 0) return false;
  board[pick(free)] = piece;
  return true;
}

const ALL = Array.from({ length: 64 }, (_, i) => i);
const near = (sq: number, d: number) =>
  ALL.filter((s) => Math.abs((s & 7) - (sq & 7)) <= d && Math.abs((s >> 3) - (sq >> 3)) <= d);

function randomPosition(): { fen: string; attack: string; defence: string } | null {
  const board: Board = Array(64).fill(null);
  // black king somewhere near the top edge or a corner, where mates happen
  const bk = pick([...ALL.filter((s) => s >> 3 >= 6), ...[0, 7, 56, 63, 48, 55]]);
  board[bk] = 'k';

  // pawn shelter in front of the king, some of it missing
  const fwd = (bk >> 3) >= 6 ? -8 : 8;
  for (const df of [-1, 0, 1]) {
    const s = bk + fwd + df;
    if (s < 8 || s > 55 || Math.abs((s & 7) - (bk & 7)) > 1) continue;
    if (rand() < 0.65) board[s] = 'p';
    else if (rand() < 0.3 && s + fwd >= 8 && s + fwd <= 55) board[s + fwd] = 'p';
  }
  for (let i = int(0, 3); i > 0; i--) place(board, 'p', ALL.filter((s) => s >= 8 && s < 56));

  const defence = pick(DEFENCE_SETS);
  for (const p of defence) if (!place(board, p, near(bk, 3))) return null;

  // white king far from the action, usually
  if (!place(board, 'K', rand() < 0.8 ? ALL.filter((s) => s >> 3 <= 2) : ALL)) return null;
  for (let i = int(0, 3); i > 0; i--) place(board, 'P', ALL.filter((s) => s >= 8 && s < 48));

  const attack = pick(ATTACK_SETS);
  for (const p of attack) if (!place(board, p, rand() < 0.6 ? near(bk, 4) : ALL)) return null;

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
  return { fen: `${rows.join('/')} w - - 0 1`, attack, defence };
}

// swap colours and mirror top to bottom, so some puzzles are black to move
function flipColors(fen: string): string {
  const [placement] = fen.split(' ');
  const swapped = placement
    .split('/')
    .reverse()
    .map((row) => [...row].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(''))
    .join('/');
  return `${swapped} b - - 0 1`;
}

function describe(attack: string, defence: string): string {
  const counts = (s: string) => {
    const m = new Map<string, number>();
    for (const c of s.toUpperCase()) m.set(c, (m.get(c) ?? 0) + 1);
    return [...m].map(([c, n]) => (n === 1 ? NAMES[c] : `${n === 2 ? 'two' : 'three'} ${NAMES[c]}s`));
  };
  const a = counts(attack);
  const words = a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0];
  const title = words[0].toUpperCase() + words.slice(1);
  if (!defence) return title;
  return `${title} vs ${counts(defence).join(' and ')}`;
}

interface Found {
  name: string;
  fen: string;
  mateIn: number;
}

const found: Found[] = [];
const seen = new Set<string>();
const need = () => Object.entries(QUOTA).some(([n, q]) => found.filter((f) => f.mateIn === +n).length < q);
const t0 = Date.now();

for (let attempt = 0; attempt < MAX_ATTEMPTS && need(); attempt++) {
  const cand = randomPosition();
  if (!cand) continue;
  let fen = cand.fen;
  try {
    const pos = Position.fromFen(fen);
    if (pos.inCheck()) continue; // starting in check makes for dull puzzles
  } catch {
    continue; // black already in check, kings touching, etc.
  }
  // cheap pre-check before spending time on the full search
  const quick = solveMate(fen, { maxMoves: 1, findAllKeys: true });
  if (quick.status === 'mate' && quick.keys.length > 1) continue;

  const r = solveMate(fen, { maxMoves: 4, findAllKeys: true, timeLimitMs: TIME_LIMIT_MS });
  if (r.status !== 'mate' || r.keys.length !== 1) continue;
  const have = found.filter((f) => f.mateIn === r.mateIn).length;
  if (have >= QUOTA[r.mateIn]) continue;
  if (rand() < 0.3) fen = flipColors(fen);
  const key = fen.split(' ')[0];
  if (seen.has(key)) continue;
  seen.add(key);
  found.push({ name: describe(cand.attack, cand.defence), fen, mateIn: r.mateIn });
  console.log(
    `${String(found.length).padStart(3)}  mate in ${r.mateIn}  ${r.keys[0].padEnd(7)} ${fen}  (attempt ${attempt}, ${((Date.now() - t0) / 1000).toFixed(0)}s)`,
  );
}

found.sort((a, b) => a.mateIn - b.mateIn);
const body = found
  .map((p) => `  { name: ${JSON.stringify(p.name)}, mateIn: ${p.mateIn}, fen: ${JSON.stringify(p.fen)} },`)
  .join('\n');
writeFileSync(
  new URL('../src/ui/generated-puzzles.ts', import.meta.url),
  `// Generated by scripts/generate-puzzles.ts. Each one is proven to have a single key move.\nimport type { Puzzle } from './puzzles';\n\nexport const GENERATED: Puzzle[] = [\n${body}\n];\n`,
);
console.log(`\nwrote ${found.length} puzzles in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
