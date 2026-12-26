import { Position } from '../engine/position';
import { MateSolver } from './mate';
import { estimateLine } from './estimate';
import type { Candidate } from './generate';

// A forced mate in four can still finish earlier after a weak reply.
// Search even cooperative play through the attacker's third turn.
export function hasShortcut(pos: Position, plies = 5): boolean {
  for (const move of pos.pseudoMoves()) {
    if (!pos.makeMove(move)) continue;
    const shortcut = (plies % 2 === 1 && pos.isCheckmate()) ||
      (plies > 1 && hasShortcut(pos, plies - 1));
    pos.unmakeMove();
    if (shortcut) return true;
  }
  return false;
}

// Compose corner endgames with a waiting pawn and a pair of attacking pieces.
// Use only the calendar day for randomness, never device speed or player history.
export function* dailyCandidates(date: string): Generator<Candidate> {
  const day = Math.floor(Date.parse(date + 'T00:00:00Z') / 86400000);
  if (!Number.isFinite(day)) throw Error('Invalid daily date');
  let seed = day + 100000;
  function roll(n: number): number {
    seed = seed * 48271 % 2147483647;
    return Math.floor(seed * n / 2147483647);
  }
  const solver = new MateSolver();
  const black = !!(day & 2);
  const tried = new Set<string>();
  for (;;) {
    const board = Array<string>(64).fill('1');
    board[0] = 'k';
    board[[16, 17, 18, 10, 25, 26][roll(6)]] = 'K';
    board[8 + 8 * roll(3) + 4 + roll(4)] = 'p';
    if (!roll(5)) board[8 + roll(2)] = 'p';
    const pair = ['BN', 'NN', 'BP', 'NP'][roll(4)];
    for (const piece of pair) {
      let i: number;
      do { i = piece === 'P' ? 26 + roll(6) : 8 + roll(48); } while (board[i] !== '1');
      board[i] = piece;
    }
    const rows = board.join('').match(/.{8}/g)!;
    if (day & 1) rows.forEach((row, i) => rows[i] = [...row].reverse().join(''));
    if (black) rows.reverse();
    let layout = rows.join('/').replace(/1+/g, run => String(run.length));
    if (black) layout = layout.replace(/[a-z]/gi, c => c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase());
    if (tried.has(layout)) continue;
    tried.add(layout);
    const fen = layout + (black ? ' b' : ' w') + ' - - 0 1';
    let pos: Position;
    try { pos = Position.fromFen(fen); } catch { continue; } // defender already in check
    if (pos.inCheck()) continue;
    const proof = solver.solve(fen, { maxMoves: 4, findAllKeys: true });
    if (proof.mateIn !== 4 || proof.keyUci.length !== 1 || hasShortcut(pos)) continue;
    const puzzle = { fen, name: 'Corner endgame', mateIn: 4 };
    yield { puzzle, key: proof.keyUci[0], line: proof.line, score: estimateLine(puzzle, proof) };
  }
}
