import { difficulty } from './difficulty';
import { GENERATED } from './generated-puzzles';
import { TACTICS } from './generated-tactics';

// mate puzzles have mateIn; win-material puzzles have kind 'material' instead
export interface Puzzle {
  estimate?: number;
  name: string;
  fen: string;
  mateIn?: number;
  kind?: 'material';
  target?: number; // verified gain in centipawns after the defence
}

const CLASSICS: Puzzle[] = [
  { name: 'Back-rank mate', mateIn: 1, fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1' },
  { name: "Scholar's mate", mateIn: 1, fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4' },
  { name: 'Smothered mate', mateIn: 2, fen: '5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1' },
  { name: 'Rook sacrifice', mateIn: 2, fen: 'kbK5/pp6/1P6/8/8/8/8/R7 w - - 0 1' },
  { name: 'Opera Game finish (Morphy, 1858)', mateIn: 2, fen: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 18' },
  { name: 'King and rook mate', mateIn: 3, fen: '6k1/8/4K3/8/8/8/8/R7 w - - 0 1' },
  { name: "Philidor's smothered mate", mateIn: 4, fen: '5r1k/6pp/8/6N1/2Q5/8/8/6K1 w - - 0 1' },
  { name: 'King and queen mate', mateIn: 4, fen: '8/8/8/8/6k1/8/4K3/Q7 w - - 0 1' },
];

export const PUZZLES: Puzzle[] = [...CLASSICS, ...GENERATED, ...TACTICS].sort(
  (a, b) => difficulty[a.fen] - difficulty[b.fen],
);

// Lower bounds for each half-point. Fixed cutoffs keep ratings stable as puzzles
// are added. Each existing tier starts at an even number on the ten-point scale.
const thresholds = [
  0,   50,  53,  56,       // Beginner
  100, 139, 142, 144,      // Easy
  150, 214, 219, 230,      // Intermediate
  250, 260, 265, 278,      // Advanced
  350, 393, 406, 415, 428, // Expert
];
const tiers = ['Beginner', 'Easy', 'Intermediate', 'Advanced', 'Expert'];

export function rating(puzzle: Puzzle): number {
  const score = puzzle.estimate ?? difficulty[puzzle.fen];
  for (let i = thresholds.length - 1; i > 0; i--) {
    if (score >= thresholds[i]) return i / 2;
  }
  return 0;
}

export function tier(puzzle: Puzzle): string {
  return tiers[Math.min(Math.floor(rating(puzzle) / 2), tiers.length - 1)];
}
