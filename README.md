# chess-puzzle-solver

A TypeScript app that finds forced mates in a chess position given as FEN. It shows the key move, the main line, and the result of every defence. It also reports when a puzzle has more than one working first move.

The chess engine is written from scratch rather than built on chess.js. There are no runtime dependencies.

## Running it

```
npm install
npm run dev
```

Other scripts:

```
npm test                 # vitest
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

## How it works

**Engine** (`src/engine`). The board is a 0x88 array, which makes off-board checks a single bitwise AND. Moves are packed into ints. Positions are hashed with Zobrist keys, updated incrementally in makeMove/unmakeMove. Move generation is verified against the standard [perft numbers](https://www.chessprogramming.org/Perft_Results) and matches on all five test positions. It runs at about 9M nodes/sec in Node.

**Solver** (`src/solver/mate.ts`). Finding a forced mate is a different problem from finding a good move. On the attacker's turn, one move that works is enough. On the defender's turn, every reply has to lose. The solver is an AND/OR search with no evaluation function, so a reported mate in 3 is a proof.

Search optimizations:
- trying mate in 1, then 2, then 3, so the first answer is the shortest one
- on the last move only checks can mate, so it skips everything else
- trying checks with the fewest replies first
- trying defender moves that refuted something nearby first
- a transposition table that remembers both "mates in ≤ k" and "doesn't mate in ≤ k"

The search runs in a Web Worker so the page stays responsive, and it can be stopped or limited by time.

## Puzzles

The site comes with 107 puzzles.

- **62 mate puzzles**, mate in 1 to mate in 4. Eight are well-known positions. The rest come from `scripts/generate-puzzles.ts`, which builds random positions around common mating setups and keeps only the ones the solver proves have exactly one winning first move.
- **45 win-material puzzles** from `scripts/generate-tactics.ts`. In each one, a single move wins at least two points of material and every other move is at least two points worse. Plain hanging pieces are filtered out, so the win has to come from a check, a fork or a combination.

The test suite checks every puzzle again.

**Tactic search** (`src/solver/tactics.ts`). For positions without a forced mate, Solve falls back to an alpha-beta search with iterative deepening, a capture-only quiescence search so it never stops halfway through an exchange, and a check extension. It reports the best move, the line, and how much material it wins.

**Computer opponent** (`src/solver/opponent.ts`). When you play moves on the board, the computer answers for the other side. It takes its own quick mate if it has one, otherwise avoids being mated for as long as it can, and otherwise plays the best move by material.

## Limitations

The tactic search only counts material, so it is good at forks and combinations but weak at positional chess. Long mates (6+) in open positions can take too long. Proof-number search would be the natural next step. Repetitions and the 50-move rule are ignored during the search, which is normal for composed problems.
