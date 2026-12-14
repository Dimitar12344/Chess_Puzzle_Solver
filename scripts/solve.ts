import { solveMate } from '../src/solver/mate';

const [fen, depth = '5'] = process.argv.slice(2);
if (!fen) {
  console.error('usage: npm run solve -- "<FEN>" [maxMoves]');
  process.exit(1);
}
const r = solveMate(fen, { maxMoves: Number(depth), findAllKeys: true, timeLimitMs: 120_000 });
if (r.status === 'mate') {
  console.log(`Mate in ${r.mateIn}. Key: ${r.keys.join(', ')}${r.keys.length > 1 ? '  (cooked: multiple solutions)' : ''}`);
  console.log(`Main line: ${r.line.join(' ')}`);
  for (const v of r.variations) console.log(`  ${v.defence.padEnd(8)} ${v.line.join(' ').padEnd(8)} mate in ${v.mateIn}`);
} else {
  console.log(`Result: ${r.status} (searched to mate in ${r.searchedDepth})`);
}
console.log(`${r.nodes.toLocaleString()} nodes, ${r.ttHits.toLocaleString()} TT hits, ${r.elapsedMs.toFixed(0)} ms`);
