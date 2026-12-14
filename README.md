# Chess Puzzle Solver

A browser app that proves forced checkmates ("mate in N" puzzles). It has no dependencies: the chess engine, move generator and search are written from scratch in TypeScript.

Paste a position in FEN and it returns the key move, the full main line, every defence with its refutation, and a warning when a puzzle has more than one solution.

## Features

- **Move generator** on a 0x88 board, checked against the standard [perft](https://www.chessprogramming.org/Perft_Results) node counts for castling, en passant, promotions and pins. Runs at about 9M nodes/s in Node.
- **Mate solver** using AND/OR proof search with iterative deepening, so the first mate it finds is the shortest one. There is no evaluation function, so every result is an actual proof.
- **Search optimizations:**
  - Only checking moves are tried on the attacker's last move.
  - Checks and forcing moves are tried first.
  - Defences that refuted earlier lines are tried first (killer heuristic).
  - A Zobrist-hashed transposition table stores proven upper and lower bounds.
- **Cook detection:** reports every key move that works, not just the first one found.
- **Web Worker:** the search runs off the main thread, with live progress, a time limit and a Stop button.
- **Interactive board:** step through the solution with the buttons or arrow keys, and flip the board.

## Getting started

```bash
npm install
npm run dev        # open http://localhost:5173
npm test           # 28 tests: perft, FEN/SAN, solver
npm run build      # typecheck + production bundle in dist/
```

Command line:

```bash
npm run solve -- "5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1" 3
# Mate in 2. Key: Qg8+
# Main line: Qg8+ Rxg8 Nf7#

npm run perft -- "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" 5
# perft(5) = 4,865,609
```

## How the solver works

"Can the side to move force mate in n?" is a two-player AND/OR tree:

- **Attacker node (OR):** true if *any* move leads to a defender node that loses.
- **Defender node (AND):** true if *every* reply leads to an attacker node that still mates in n-1. With no legal replies, it is true only if the defender is in check, because stalemate is not a win.

The solver tries n = 1, 2, 3, … in order. Results are cached by Zobrist hash as two bounds, "mates in ≤ k" and "does not mate in ≤ k", so a position reached by a different move order, or at a different depth, is not searched again. After a proof is found, the main line is extracted by having the defender pick the reply that delays mate longest at each step.

## Project layout

```
src/engine/     constants, 0x88 Position (make/unmake, FEN, hashing), SAN/UCI, perft
src/solver/     mate search, transposition table, Web Worker entry
src/ui/         board renderer, sample puzzles, styles
src/main.ts     app wiring
tests/          vitest suites
scripts/        CLI solve and perft
```

## Limitations

- The solver only looks for forced mates. It does not find positional or material-winning "best moves".
- Deep mates (6+ moves) in open positions can exceed the time limit. A proof-number search would be the next step for those.
- Repetition and the 50-move rule are ignored inside a mate search, which is the standard convention for composed problems.
