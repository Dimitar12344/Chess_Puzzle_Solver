# Chess Puzzle Solver

A chess puzzle site with its own engine, written from scratch in TypeScript. You play through mate and win-material puzzles against a computer opponent, and it checks every move you make. The solver can also show the full answer to any puzzle.

**Live site: https://dimitar12344.github.io/Chess_Puzzle_Solver/**

The numbered puzzles run independently of Stockfish. The move generator, the search algorithms and the UI are all written by hand, without chess.js or a UI framework.

## Generated practice

Choose **Generate puzzle** to play a quick checkmate, a deeper checkmate or a material tactic. A worker plays randomized legal games, searches for a single winning key and skips positions already in the ladder or seen in this session. The browser downloads Stockfish 18 Lite only when generating. Next generates another challenge of the same kind. Choose a number or Random to return to the ladder.

Stockfish must agree on the first move and mate distance for checkmates. For material tactics it must also agree on the next attacking move after the built-in reply and evaluate the resulting line in the player's favour. These are depth-12 checks. They cannot guarantee perfect play.

## Independent ladder check

Run `npm run validate` to write `stockfish.json` or [download the latest deployment report](https://dimitar12344.github.io/Chess_Puzzle_Solver/stockfish.json). Each deployment compares the custom solver's first move against Stockfish, checking the requested mate distance or a positive centipawn evaluation for material. A disagreement calls for review. Equivalent moves and shallow search can both cause discrepancies.

[Stockfish.js](https://github.com/nmrugg/stockfish.js) is distributed separately under [GPLv3](https://www.gnu.org/licenses/gpl-3.0.html). The worker uses the unmodified [18.0.8 package](https://registry.npmjs.org/stockfish/-/stockfish-18.0.8.tgz).

## Features

- **552 puzzles**: 344 mate puzzles (mate in 1 to 4) and 208 win-material puzzles, with Next and Random buttons.
- **Play on the board**: drag a piece, or click it and then a square. Only legal moves are allowed, and the squares a piece can reach are highlighted.
- **Move checking**: each move turns its square green with a ✓ if it still wins, or red with a ✕ if it doesn't. Mate puzzles require checkmate within the listed number of moves. You can choose any promotion piece.
- **Computer opponent**: the other side replies to your moves, choosing the defence that lasts longest.
- **Solver**: Solve works on the puzzle or on any position you reach by playing moves. It gives the key move, the full line and every defence with its refutation. It also warns when a puzzle has more than one solution. For positions with no forced mate, it gives the best move and how much material it wins.
- **Board themes**: 6 board colors and 4 piece sets (Classic, Newspaper, Ivory, Letters), saved in the browser.
- **Timer**: the clock starts when you load or reset a puzzle and stops when you solve it or reveal the solution.
- **Background search**: searches run in a Web Worker, so the page stays responsive. They show progress and can be stopped at any time.

## Running it

```
npm install
npm run dev
```

Other scripts:

```
npm test                 # run the test suite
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

**Move checking** (`src/main.ts`). The mate checker counts down the moves left to meet the target. Material puzzles use the same search depth for Solve and move checking. The computer follows the displayed defence as long as the player follows the line. Alternative moves must match the best evaluation. A material puzzle requires the verified net gain after the opponent replies, or checkmate.

**Computer opponent** (`src/solver/opponent.ts`). It takes its own quick mate if it has one, otherwise avoids being mated for as long as it can, and otherwise plays the best move by material.

## Puzzles

Each puzzle shows an estimated difficulty in half-point steps. Beginner spans 0–1.5, Easy 2–3.5, Intermediate 4–5.5, Advanced 6–7.5, and Expert 8–10. Fixed thresholds translate engine scores to these levels so adding puzzles does not change existing ratings.

Puzzle 1 starts with a back-rank mate. The path advances through Beginner, Easy, Intermediate, Advanced and Expert. Progress is stored by position in the browser, so a new ranking keeps previous solves. The site opens at the first unsolved position.

Run `npx tsx scripts/rank.ts` after changing the catalog. It estimates difficulty from solution length, legal choices, quiet moves, defensive replies and search effort. The scores are estimates and may differ from individual player experience.

- **344 mate puzzles.** Eight are well-known positions, including the finish of Morphy's Opera Game and Philidor's smothered mate. The other 336 come from `scripts/generate-puzzles.ts`, which builds random positions around common mating setups. It keeps only the ones the solver proves have exactly one winning first move.
- **208 win-material puzzles.** Each solution wins at least two points after the opponent replies. The tests independently check the best guaranteed material balance at every turn through the displayed line (two or four half-moves). Run `npx tsx scripts/check-material.ts` for a deeper audit. It compares every opening move at six half-moves, verifies the continuation, and searches four more half-moves from the final position for delayed losses. These checks are bounded by search depth.

The test suite replays all 552 solutions and checks the final positions.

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

## PostgreSQL setup

The website still uses local storage. The private `chess` schema stores ranked puzzles, attempts and completions. Browser roles have no access. The schema references Supabase Auth user IDs and contains no passwords.

Run `npm ci` and `npm run db:prepare` to generate SQL from the ranked catalog. The Database check workflow also publishes both scripts as a tested artifact.

- For a new Supabase project, run `supabase/setup.sql` once in the SQL editor. It creates and populates the schema in one transaction.
- If applying the migration separately, run only `supabase/seed.sql` afterwards. Use that same seed script for catalog updates. It preserves puzzle IDs by FEN and removes retired positions from the ladder without deleting their history.
- Verify with `select count(*) from chess.puzzles where ladder_number is not null;` and compare against the generated count.

The database check runs in a disposable PostgreSQL instance with stand-ins for Supabase roles and the user table. Keep credentials out of the frontend and repository.
