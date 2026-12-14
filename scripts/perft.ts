import { Position } from '../src/engine/position';
import { perft } from '../src/engine/perft';

const fen = process.argv[2] ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const depth = Number(process.argv[3] ?? 4);
const pos = Position.fromFen(fen);
const t0 = performance.now();
const n = perft(pos, depth);
const ms = performance.now() - t0;
console.log(`perft(${depth}) = ${n.toLocaleString()}  ${ms.toFixed(0)} ms  ${Math.round(n / (ms / 1000)).toLocaleString()} nodes/s`);
