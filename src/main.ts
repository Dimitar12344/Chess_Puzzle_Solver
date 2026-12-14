import { moveFrom, moveTo } from './engine/constants';
import { parseMove } from './engine/notation';
import { FenError, Position } from './engine/position';
import type { MateResult } from './solver/mate';
import type { SolveRequest, WorkerMessage } from './solver/worker';
import { BoardView, type Highlight } from './ui/board';
import { PUZZLES } from './ui/puzzles';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const boardView = new BoardView($('board'));
const fenInput = $<HTMLTextAreaElement>('fen');
const fenError = $('fen-error');
const sample = $<HTMLSelectElement>('sample');
const solveBtn = $<HTMLButtonElement>('solve');
const stopBtn = $<HTMLButtonElement>('stop');
const statusEl = $('status');
const resultEl = $('result');

let rootFen = '';
/** Positions along the displayed line: index 0 is the puzzle, index k is after k half-moves. */
let frames: { pos: Position; last?: Highlight }[] = [];
let frame = 0;
let worker: Worker | null = null;

for (const [i, p] of PUZZLES.entries()) sample.add(new Option(p.name, String(i)));
sample.add(new Option('Custom', 'custom'));

function loadFen(fen: string): boolean {
  try {
    const pos = Position.fromFen(fen);
    rootFen = pos.toFen();
    frames = [{ pos }];
    frame = 0;
    fenError.textContent = '';
    resultEl.hidden = true;
    draw();
    return true;
  } catch (e) {
    fenError.textContent = e instanceof FenError ? e.message : 'Invalid FEN';
    return false;
  }
}

function draw(): void {
  const f = frames[frame];
  boardView.render(f.pos, f.last);
  document.querySelectorAll('#line .mv').forEach((el, i) => {
    el.classList.toggle('active', i + 1 === frame);
  });
}

function goTo(k: number): void {
  frame = Math.max(0, Math.min(frames.length - 1, k));
  draw();
}

function buildFrames(line: string[]): void {
  const pos = Position.fromFen(rootFen);
  frames = [{ pos: pos.clone() }];
  for (const san of line) {
    const m = parseMove(pos, san);
    if (m === null) break;
    pos.makeMove(m);
    frames.push({ pos: pos.clone(), last: { from: moveFrom(m), to: moveTo(m) } });
  }
  frame = 0;
}

function showResult(r: MateResult): void {
  const headline = $('headline');
  const cook = $('cook');
  const lineEl = $('line');
  const tbody = $('variations').querySelector('tbody')!;
  const stats = $('stats');

  const secs = (r.elapsedMs / 1000).toFixed(2);
  stats.innerHTML = '';
  for (const [k, v] of [
    ['Nodes', r.nodes.toLocaleString()],
    ['TT hits', r.ttHits.toLocaleString()],
    ['Time', `${secs} s`],
    ['Speed', `${Math.round(r.nodes / Math.max(r.elapsedMs / 1000, 1e-3)).toLocaleString()} n/s`],
  ]) {
    stats.append(Object.assign(document.createElement('dt'), { textContent: k }));
    stats.append(Object.assign(document.createElement('dd'), { textContent: v }));
  }

  lineEl.replaceChildren();
  tbody.replaceChildren();
  cook.hidden = true;

  if (r.status !== 'mate') {
    const msg = {
      none: `No forced mate within ${r.searchedDepth} moves.`,
      timeout: `Time limit reached. No mate found up to mate in ${r.searchedDepth}.`,
      'game-over': 'The game is already over in this position.',
    }[r.status];
    statusEl.textContent = msg;
    resultEl.hidden = true;
    return;
  }

  resultEl.hidden = false;
  statusEl.textContent = `Solved in ${secs} s.`;
  headline.textContent = `Mate in ${r.mateIn}: ${r.keys[0]}`;
  if (r.keys.length > 1) {
    cook.hidden = false;
    cook.textContent = `Cooked: ${r.keys.length} key moves work (${r.keys.join(', ')}).`;
  }

  buildFrames(r.line);
  const startPos = frames[0].pos;
  const blackFirst = startPos.turn === 1;
  let moveNo = startPos.fullmove;
  r.line.forEach((san, i) => {
    const whiteMove = (i % 2 === 0) !== blackFirst;
    if (whiteMove || i === 0) {
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = whiteMove ? `${moveNo}.` : `${moveNo}…`;
      lineEl.append(num);
    }
    const b = document.createElement('button');
    b.className = 'mv';
    b.textContent = san;
    b.onclick = () => goTo(i + 1);
    lineEl.append(b);
    if (!whiteMove) moveNo++;
  });

  for (const v of r.variations) {
    const tr = document.createElement('tr');
    for (const text of [v.defence, v.line.join(' '), String(v.mateIn)]) {
      tr.append(Object.assign(document.createElement('td'), { textContent: text }));
    }
    tbody.append(tr);
  }
  draw();
}

function setRunning(running: boolean): void {
  solveBtn.disabled = running;
  stopBtn.disabled = !running;
}

function solve(): void {
  if (!loadFen(fenInput.value)) return;
  worker?.terminate();
  worker = new Worker(new URL('./solver/worker.ts', import.meta.url), { type: 'module' });
  setRunning(true);
  statusEl.textContent = 'Searching…';
  worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
    const msg = e.data;
    if (msg.type === 'progress') {
      const p = msg.progress;
      statusEl.textContent = `Trying mate in ${p.depth}… ${p.nodes.toLocaleString()} nodes`;
    } else if (msg.type === 'result') {
      setRunning(false);
      showResult(msg.result);
    } else {
      setRunning(false);
      statusEl.textContent = `Error: ${msg.message}`;
    }
  };
  const req: SolveRequest = {
    fen: rootFen,
    maxMoves: Number($<HTMLSelectElement>('depth').value),
    timeLimitMs: Number($<HTMLSelectElement>('time').value),
  };
  worker.postMessage(req);
}

sample.onchange = () => {
  if (sample.value === 'custom') return;
  fenInput.value = PUZZLES[Number(sample.value)].fen;
  loadFen(fenInput.value);
  statusEl.textContent = 'Ready.';
};
fenInput.oninput = () => {
  sample.value = 'custom';
  loadFen(fenInput.value);
};
solveBtn.onclick = solve;
stopBtn.onclick = () => {
  worker?.terminate();
  worker = null;
  setRunning(false);
  statusEl.textContent = 'Stopped.';
};
$('first').onclick = () => goTo(0);
$('prev').onclick = () => goTo(frame - 1);
$('next').onclick = () => goTo(frame + 1);
$('last').onclick = () => goTo(frames.length - 1);
$('flip').onclick = () => {
  boardView.flipped = !boardView.flipped;
  draw();
};
document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLTextAreaElement) return;
  if (e.key === 'ArrowLeft') goTo(frame - 1);
  if (e.key === 'ArrowRight') goTo(frame + 1);
});

fenInput.value = PUZZLES[2].fen;
sample.value = '2';
loadFen(fenInput.value);
