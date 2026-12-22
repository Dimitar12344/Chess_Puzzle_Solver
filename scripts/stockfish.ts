import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { PUZZLES } from '../src/ui/puzzles';
import { solveMate } from '../src/solver/mate';
import { solveTactic } from '../src/solver/tactics';
import { Uci, agrees } from '../src/solver/uci';

const base = 'node_modules/stockfish/bin/stockfish-18-lite-single';
const dev = process.argv.includes('--dev');
const out = dev ? 'public/engine' : 'dist/engine';
const building = process.argv.includes('--build');
if (building || dev) {
  mkdirSync(out, { recursive: true });
  for (const ext of ['js', 'wasm']) copyFileSync(base + '.' + ext, out + '/stockfish-18-lite-single.' + ext);
  writeFileSync(out + '/NOTICE.txt', 'Stockfish.js 18.0.8, GPL-3.0. Unmodified lite single-thread build.\n' +
    'Source and build instructions: https://github.com/nmrugg/stockfish.js\n' +
    'Package: https://registry.npmjs.org/stockfish/-/stockfish-18.0.8.tgz\n' +
    'License: https://www.gnu.org/licenses/gpl-3.0.txt\n');
}

async function audit() {
  const child = spawn(process.execPath, [base + '.js'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const engine = new Uci(line => child.stdin.write(line + '\n'));
  createInterface({ input: child.stdout }).on('line', line => engine.receive(line));
  child.on('error', e => engine.abort(e));
  child.stdin.on('error', e => engine.abort(e));
  child.on('exit', () => engine.abort(Error('Stockfish exited early.')));
  try {
    const name = await engine.init();
    const depth = 12;
    const results = [];
    console.log(name, 'search depth', depth);
    for (const [index, p] of PUZZLES.entries()) {
      const started = performance.now();
      const key = p.mateIn ? solveMate(p.fen, { maxMoves: p.mateIn }).keyUci[0] : solveTactic(p.fen).bestUci;
      if (!key) throw Error('No custom engine solution for #' + (index + 1));
      const customMs = Math.round(performance.now() - started);
      const analysis = await engine.analyse(p.fen, depth);
      const match = agrees(analysis, key, p.mateIn);
      results.push({ number: index + 1, fen: p.fen, mateIn: p.mateIn, key, customMs, analysis, match });
      if (!match) console.log('Review', index + 1, key, analysis.best, analysis.unit, analysis.score);
    }
    const summary = {
      engine: name, depth, total: results.length,
      sameMove: results.filter(r => r.key === r.analysis.best).length,
      mateConfirmed: results.filter(r => r.mateIn && r.match).length,
      materialMoveAndAdvantage: results.filter(r => !r.mateIn && r.match).length,
      review: results.filter(r => !r.match).length,
    };
    console.log('STOCKFISH_REPORT', JSON.stringify(summary));
    writeFileSync(building ? 'dist/stockfish.json' : 'stockfish.json', JSON.stringify({ summary, results }, null, 2));
  } finally { child.kill(); }
}
if (!dev && (!building || process.env.GITHUB_ACTIONS === 'true')) await audit();
