export interface Puzzle {
  name: string;
  fen: string;
}

/** Sample positions. Each was verified with the solver in tests/solver.test.ts. */
export const PUZZLES: Puzzle[] = [
  { name: 'Back-rank mate · mate in 1', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1' },
  { name: "Scholar's mate · mate in 1", fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4' },
  { name: 'Smothered mate · mate in 2', fen: '5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1' },
  { name: 'Rook sacrifice · mate in 2', fen: 'kbK5/pp6/1P6/8/8/8/8/R7 w - - 0 1' },
];
