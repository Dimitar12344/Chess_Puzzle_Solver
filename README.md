# Chess Puzzle Solver

A chess puzzle site with its own engine, written from scratch in TypeScript. You play through mate and win-material puzzles against a computer opponent, and it checks every move you make. You can also paste in any position and have it solved.

**Live site: https://dimitar12344.github.io/Chess_Puzzle_Solver/**

There are no runtime dependencies. The move generator, the search algorithms and the UI are all written by hand, without chess.js or a UI framework.

## Features

- **107 puzzles**: 62 mate puzzles (mate in 1 to 4) and 45 win-material puzzles, with Next and Random buttons.
- **Play on the board**: drag a piece, or click it and then a square. Only legal moves are allowed, and the squares a piece can reach are highlighted.
- **Move checking**: each move turns its square green with a ✓ if it still wins, or red with a ✕ if it doesn't. Any forced mate counts, not just the fastest one.
- **Computer opponent**: the other side replies to your moves, choosing the defence that lasts longest.
- **Solver**: Solve gives the key move, the full line and every defence with its refutation. It also warns when a puzzle has more than one solution. For positions with no forced mate, it gives the best move and how much material it wins.
- **Board themes**: 6 board colors and 4 piece sets (Classic, Newspaper, Ivory, Letters), saved in the browser.
- **Background search**: searches run in a Web Worker, so the page stays responsive. They show progress and can be stopped or limited by time.

## Running it

```
npm install
npm run dev
```

Other scripts:

```
npm test                 # 159 tests (vitest)
npm run build            # typecheck + bundle
npm run solve -- "<fen>" [maxMoves]
npm run perft -- "<fen>" [depth]
npm run puzzles          # regenerate the mate puzzles
npm run tactics          # regenerate the win-material puzzles
```

Example:

```
$ npm run solve -- "5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1"
Mate in 2. Key: Qg8+
Main line: Qg8+ Rxg8 Nf7#
```

Every push to `main` is tested, built and deployed to GitHub Pages by a GitHub Actions workflow.

## How it works

**Engine** (`src/engine`). The board is a 0x88 array, which makes off-board checks a single bitwise AND. Moves are packed into ints. Positions are hashed with Zobrist keys, updated incrementally in makeMove/unmakeMove. Move generation is verified against the standard [perft numbers](https://www.chessprogramming.org/Perft_Results) and matches on all five test positions. It runs at about 9M nodes/sec in Node.

**Mate solver** (`src/solver/mate.ts`). Finding a forced mate is a different problem from finding a good move. On the attacker's turn, one move that works is enough. On the defender's turn, every reply has to lose. The solver is an AND/OR search with no evaluation function, so a reported mate in 3 is a proof.

Search optimizations:
- trying mate in 1, then 2, then 3, so the first answer is the shortest one
- on the last move only checks can mate, so it skips everything else
- trying checks with the fewest replies first
- trying defender moves that refuted something nearby first
- a transposition table that remembers both "mates in ≤ k" and "doesn't mate in ≤ k"

**Tactic search** (`src/solver/tactics.ts`). For positions without a forced mate, Solve falls back to an alpha-beta search with iterative deepening, a capture-only quiescence search so it never stops halfway through an exchange, and a check extension. It reports the best move, the line, and how much material it wins.

**Move checking** (`src/main.ts`). In a mate puzzle, a move is correct if the solver can still prove a forced mate after it, searching a few moves past the puzzle's length. Each correct move records how long its mate is, so the next move is judged against that line. In a win-material puzzle, a move is correct if it scores within 0.8 pawns of the best move.

**Computer opponent** (`src/solver/opponent.ts`). It takes its own quick mate if it has one, otherwise avoids being mated for as long as it can, and otherwise plays the best move by material.

## Puzzles

- **62 mate puzzles.** Eight are well-known positions, including the finish of Morphy's Opera Game and Philidor's smothered mate. The other 54 come from `scripts/generate-puzzles.ts`, which builds random positions around common mating setups. It keeps only the ones the solver proves have exactly one winning first move.
- **45 win-material puzzles** from `scripts/generate-tactics.ts`. In each one, a single move wins at least two points of material and every other move is at least two points worse. Plain hanging pieces are filtered out, so the win has to come from a check, a fork or a combination.

The test suite checks every puzzle again.

## Project layout

```
src/engine/     0x88 board, move generation, FEN, SAN/UCI, Zobrist hashing, perft
src/solver/     mate solver, tactic search, computer opponent, Web Worker
src/ui/         board view, move input, puzzles, themes
src/main.ts     app wiring and move checking
scripts/        CLI solver, perft, puzzle generators
tests/          vitest suites
```

## Limitations

The tactic search only counts material, so it is good at forks and combinations but weak at positional chess. Long mates (6+) in open positions can take too long. Proof-number search would be the natural next step. Repetitions and the 50-move rule are ignored during the search, which is normal for composed problems.
