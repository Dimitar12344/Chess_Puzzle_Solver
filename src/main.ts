import { BLACK, moveFrom, moveTo } from './engine/constants';
import { toUci } from './engine/notation';
import { parseMove, toSan } from './engine/notation';
import { FenError, Position } from './engine/position';
import type { MateResult } from './solver/mate';
import { formatScore, materialBalance, type BestResult } from './solver/tactics';
import type { WorkerMessage, WorkerRequest } from './solver/worker';
import { BoardView, type Highlight, type Mark } from './ui/board';
import { setupCustomize } from './ui/customize';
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
const banner = $('banner');
const bannerText = $('banner-text');

interface Frame {
  pos: Position;
  last?: Highlight;
  san?: string;
  mark?: Mark;
  move?: number;
  // after a correct player move: how many player moves the forced mate still needs, counting that move
  mateLeft?: number;
}

let rootFen = '';
// frames[0] is the puzzle, frames[k] is after k plies
let frames: Frame[] = [];
let frame = 0;
let worker: Worker | null = null;
// separate worker for computer replies so a running Solve isn't interrupted
let npcWorker: Worker | null = null;
let npcRequest = 0;
// mate length of the loaded puzzle, used to judge moves; null for custom positions
let puzzleMateIn: number | null = null;
// true when the loaded puzzle is a win-material puzzle
let materialPuzzle = false;
// a material puzzle is solved once you are this far up on material after the computer replies
const WIN_MARGIN = 200;
let gradeWorker: Worker | null = null;
let gradeRequest = 0;
const npcToggle = $<HTMLInputElement>('npc');

// one group per mate length, plus one for win-material puzzles, numbered within the group
const groupName = (p: (typeof PUZZLES)[number]) => (p.kind === 'material' ? 'Win material' : `Mate in ${p.mateIn}`);
const groups = new Map<string, HTMLOptGroupElement>();
const counts = new Map<string, number>();
for (const [i, p] of PUZZLES.entries()) {
  const key = groupName(p);
  let g = groups.get(key);
  if (!g) {
    g = document.createElement('optgroup');
    groups.set(key, g);
    sample.append(g);
  }
  const n = (counts.get(key) ?? 0) + 1;
  counts.set(key, n);
  g.append(new Option(`#${n} ${p.name}`, String(i)));
}
for (const [key, g] of groups) g.label = `${key} (${counts.get(key)})`;
sample.add(new Option('Custom', 'custom'));
$('puzzle-count').textContent = `${PUZZLES.length} puzzles`;

function loadFen(fen: string): boolean {
  try {
    const pos = Position.fromFen(fen);
    rootFen = pos.toFen();
    cancelReply();
    pendingSolvedCheck = false;
    frames = [{ pos }];
    frame = 0;
    fenError.textContent = '';
    resultEl.hidden = true;
    renderLine();
    draw();
    return true;
  } catch (e) {
    fenError.textContent = e instanceof FenError ? e.message : 'Invalid FEN';
    return false;
  }
}

function draw(): void {
  const f = frames[frame];
  boardView.render(f.pos, f.last, f.mark);
  showBanner(f.pos);
  document.querySelectorAll('#line .mv').forEach((el, i) => {
    el.classList.toggle('active', i + 1 === frame);
  });
}

function showBanner(pos: Position): void {
  let text = '';
  if (pos.isCheckmate()) text = `Checkmate! ${pos.turn === BLACK ? 'White' : 'Black'} wins`;
  else if (pos.isStalemate()) text = 'Stalemate';
  else if (materialWon()) {
    const gain = materialBalance(pos, frames[0].pos.turn) - materialBalance(frames[0].pos, frames[0].pos.turn);
    text = `Puzzle solved! +${Math.round(gain / 100)} material`;
  }
  bannerText.textContent = text;
  banner.hidden = !text;
}

function goTo(k: number): void {
  cancelReply();
  frame = Math.max(0, Math.min(frames.length - 1, k));
  draw();
}

// a move played on the board replaces anything after the current move
function addMove(move: number): void {
  const pos = frames[frame].pos.clone();
  const san = toSan(pos, move);
  pos.makeMove(move);
  frames = frames.slice(0, frame + 1);
  frames.push({ pos, last: { from: moveFrom(move), to: moveTo(move) }, san, move });
  frame = frames.length - 1;
  renderLine();
  draw();
}

// you play the side to move in the puzzle; the computer plays the other side
function playMove(move: number): void {
  cancelReply();
  const playerSide = frames[0].pos.turn;
  const byPlayer = frames[frame].pos.turn === playerSide;
  addMove(move);
  const pos = frames[frame].pos;
  if (!byPlayer) return;
  // until the move is judged, keep the board locked so the computer doesn't reply to a wrong move
  if (materialPuzzle && !earlierMistake() && !materialWon()) {
    gradeTactic(frame, () => {
      if (frames[frame]?.mark?.kind === 'good') maybeReply();
    });
    return;
  }
  if (puzzleMateIn !== null && !earlierMistake()) {
    gradeMove(frame, () => {
      if (frames[frame]?.mark?.kind === 'good') maybeReply();
    });
    return;
  }
  maybeReply();

  function maybeReply(): void {
    if (npcToggle.checked && pos.turn !== playerSide && pos.hasLegalMove()) requestReply();
  }
}

function earlierMistake(): boolean {
  return frames.slice(1, frame).some((f) => f.mark?.kind === 'bad');
}

// how many player moves the mate has left before move k: the puzzle length at the
// start, then one less than whatever the previous correct move needed
function budgetBefore(k: number): number {
  for (let j = k - 2; j >= 1; j -= 2) {
    const left = frames[j].mateLeft;
    if (left !== undefined) return left - 1;
  }
  return puzzleMateIn ?? 0;
}

// any move that keeps a forced mate is right, even if it is slower than the fastest
// one, so search a few moves past the puzzle length before calling it wrong
const SLACK = 3;

function gradeMove(k: number, done: () => void): void {
  const f = frames[k];
  const budget = budgetBefore(k);
  const to = f.last!.to;
  // a mate on the board is right no matter how long it took
  if (f.pos.isCheckmate()) {
    f.mateLeft = 1;
    setMark(k, { sq: to, kind: 'good' });
    const moves = Math.ceil(k / 2);
    statusEl.textContent =
      moves > (puzzleMateIn ?? moves)
        ? `Checkmate in ${moves} moves. The fastest was mate in ${puzzleMateIn}.`
        : `Solved! Checkmate in ${moves}.`;
    done();
    return;
  }
  gradeWorker ??= makeWorker();
  const id = ++gradeRequest;
  setThinking(true, 'Checking your move…');
  gradeWorker.onmessage = (e: MessageEvent<WorkerMessage>) => {
    const msg = e.data;
    if (msg.type !== 'grade' || msg.id !== gradeRequest || id !== gradeRequest) return;
    setThinking(false);
    if (msg.length > 0) {
      f.mateLeft = msg.length;
      setMark(k, { sq: to, kind: 'good' });
      statusEl.textContent =
        msg.length > budget
          ? `Good move, still a forced mate in ${msg.length}. There was a quicker one.`
          : `Good move. Mate in ${msg.length === 1 ? '1' : msg.length} from here.`;
    } else if (msg.searched >= msg.maxMoves) {
      setMark(k, { sq: to, kind: 'bad' });
      statusEl.textContent = 'That lets the mate slip away. Step back with ◀ and try again.';
    } else {
      // ran out of time before proving either way: leave it unmarked
      statusEl.textContent = 'Could not check that move in time.';
    }
    done();
  };
  const maxMoves = Math.max(1, budget) + SLACK;
  gradeWorker.postMessage({ type: 'grade', fen: f.pos.toFen(), maxMoves, id } satisfies WorkerRequest);
}

// win-material puzzles: a move is right if it is about as good as the best move
const TACTIC_TOLERANCE = 80;

function gradeTactic(k: number, done: () => void): void {
  const before = frames[k - 1].pos;
  const f = frames[k];
  const to = f.last!.to;
  // a mate is always fine
  if (f.pos.isCheckmate()) {
    setMark(k, { sq: to, kind: 'good' });
    done();
    return;
  }
  gradeWorker ??= makeWorker();
  const id = ++gradeRequest;
  setThinking(true, 'Checking your move…');
  gradeWorker.onmessage = (e: MessageEvent<WorkerMessage>) => {
    const msg = e.data;
    if (msg.type !== 'grade-tactic' || msg.id !== gradeRequest || id !== gradeRequest) return;
    setThinking(false);
    if (msg.played === null || msg.best === null) {
      statusEl.textContent = 'Could not check that move in time.';
    } else if (msg.played >= msg.best - TACTIC_TOLERANCE) {
      setMark(k, { sq: to, kind: 'good' });
      statusEl.textContent = 'Good move. Keep going until the material is won.';
      pendingSolvedCheck = true;
    } else {
      setMark(k, { sq: to, kind: 'bad' });
      statusEl.textContent = 'That misses the win. Step back with ◀ and try again.';
    }
    done();
  };
  gradeWorker.postMessage({ type: 'grade-tactic', fen: before.toFen(), uci: toUci(f.move!), id } satisfies WorkerRequest);
}

// solved when it is your turn again, you have played only correct moves, and you
// are up by WIN_MARGIN compared with the start
// after the computer replies to a good move, see whether the puzzle is now solved
let pendingSolvedCheck = false;
function checkMaterialSolved(): void {
  if (!pendingSolvedCheck || !materialWon()) return;
  pendingSolvedCheck = false;
  statusEl.textContent = 'Solved! You won the material.';
}

function materialWon(): boolean {
  if (!materialPuzzle) return false;
  const start = frames[0].pos;
  const f = frames[frame];
  if (frame < 2 || f.pos.turn !== start.turn) return false;
  if (frames.slice(1).some((x) => x.mark?.kind === 'bad')) return false;
  return materialBalance(f.pos, start.turn) - materialBalance(start, start.turn) >= WIN_MARGIN;
}

function setMark(k: number, mark: Mark): void {
  if (!frames[k]) return;
  frames[k].mark = mark;
  if (k === frame) draw();
}

function requestReply(): void {
  npcWorker ??= makeWorker();
  const id = ++npcRequest;
  const fen = frames[frame].pos.toFen();
  const started = performance.now();
  setThinking(true);
  npcWorker.onmessage = (e: MessageEvent<WorkerMessage>) => {
    const msg = e.data;
    if (msg.type === 'error') {
      setThinking(false);
      statusEl.textContent = `Computer error: ${msg.message}`;
      return;
    }
    if (msg.type !== 'reply' || msg.id !== npcRequest) return;
    // short pause so the reply doesn't appear at the same instant as your move
    const wait = Math.max(0, 450 - (performance.now() - started));
    setTimeout(() => {
      if (id !== npcRequest) return;
      setThinking(false);
      if (msg.move !== null) addMove(msg.move);
      checkMaterialSolved();
    }, wait);
  };
  npcWorker.postMessage({ type: 'reply', fen, id } satisfies WorkerRequest);
}

function cancelReply(): void {
  npcRequest++;
  gradeRequest++;
  setThinking(false);
}

function setThinking(on: boolean, text = 'Computer is thinking…'): void {
  boardView.locked = on;
  const el = $('thinking');
  el.textContent = text;
  el.hidden = !on;
}

function makeWorker(): Worker {
  return new Worker(new URL('./solver/worker.ts', import.meta.url), { type: 'module' });
}

function buildFrames(line: string[]): void {
  const pos = Position.fromFen(rootFen);
  frames = [{ pos: pos.clone() }];
  for (const text of line) {
    const m = parseMove(pos, text);
    if (m === null) break;
    const san = toSan(pos, m);
    pos.makeMove(m);
    frames.push({ pos: pos.clone(), last: { from: moveFrom(m), to: moveTo(m) }, san });
  }
  frame = 0;
}

function renderLine(): void {
  const lineEl = $('line');
  lineEl.replaceChildren();
  const startPos = frames[0].pos;
  const blackFirst = startPos.turn === BLACK;
  let moveNo = startPos.fullmove;
  frames.slice(1).forEach((f, i) => {
    const whiteMove = (i % 2 === 0) !== blackFirst;
    if (whiteMove || i === 0) {
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = whiteMove ? `${moveNo}.` : `${moveNo}…`;
      lineEl.append(num);
    }
    const b = document.createElement('button');
    b.className = 'mv';
    b.textContent = f.san ?? '';
    b.onclick = () => goTo(i + 1);
    lineEl.append(b);
    if (!whiteMove) moveNo++;
  });
  $('moves').hidden = frames.length < 2;
}

function showResult(r: MateResult): void {
  const headline = $('headline');
  const cook = $('cook');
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
  $('defences').hidden = false;
  statusEl.textContent = `Solved in ${secs} s. Step through the moves or play your own on the board.`;
  headline.textContent = `Mate in ${r.mateIn}: ${r.keys[0]}`;
  if (r.keys.length > 1) {
    cook.hidden = false;
    cook.textContent = `Cooked: ${r.keys.length} key moves work (${r.keys.join(', ')}).`;
  }

  buildFrames(r.line);
  renderLine();

  for (const v of r.variations) {
    const tr = document.createElement('tr');
    for (const text of [v.defence, v.line.join(' '), String(v.mateIn)]) {
      tr.append(Object.assign(document.createElement('td'), { textContent: text }));
    }
    tbody.append(tr);
  }
  draw();
}

function showBest(r: BestResult): void {
  if (r.status === 'game-over') {
    statusEl.textContent = 'The game is already over in this position.';
    return;
  }
  resultEl.hidden = false;
  $('headline').textContent = `Best move: ${r.best} (${r.verdict})`;
  $('cook').hidden = true;
  $('defences').hidden = true;
  const stats = $('stats');
  stats.innerHTML = '';
  for (const [k, v] of [
    ['Eval', formatScore(r.score)],
    ['Depth', String(r.depth)],
    ['Nodes', r.nodes.toLocaleString()],
    ['Time', `${(r.elapsedMs / 1000).toFixed(2)} s`],
  ]) {
    stats.append(Object.assign(document.createElement('dt'), { textContent: k }));
    stats.append(Object.assign(document.createElement('dd'), { textContent: v }));
  }
  statusEl.textContent = 'Step through the line or play your own moves on the board.';
  buildFrames(r.line);
  renderLine();
  draw();
}

function setRunning(running: boolean): void {
  solveBtn.disabled = running;
  stopBtn.disabled = !running;
}

function solve(): void {
  // solve whatever is on the board right now, including moves played by hand
  if (frame > 0) fenInput.value = frames[frame].pos.toFen();
  if (!loadFen(fenInput.value)) return;
  worker?.terminate();
  cancelReply();
  worker = makeWorker();
  setRunning(true);
  statusEl.textContent = 'Searching…';
  worker.onmessage = (e: MessageEvent<WorkerMessage>) => {
    const msg = e.data;
    if (msg.type === 'progress') {
      const p = msg.progress;
      statusEl.textContent = `Trying mate in ${p.depth}… ${p.nodes.toLocaleString()} nodes`;
    } else if (msg.type === 'result') {
      if (msg.result.status === 'mate' || msg.result.status === 'game-over') {
        setRunning(false);
        showResult(msg.result);
      } else {
        // no forced mate: look for the best move instead
        statusEl.textContent = 'No forced mate. Looking for the best move…';
        worker!.postMessage({ type: 'best', fen: rootFen, timeLimitMs: 4000 } satisfies WorkerRequest);
      }
    } else if (msg.type === 'best') {
      setRunning(false);
      showBest(msg.result);
    } else if (msg.type === 'error') {
      setRunning(false);
      statusEl.textContent = `Error: ${msg.message}`;
    }
  };
  const req: WorkerRequest = {
    type: 'solve',
    fen: rootFen,
    // material puzzles have no mate, so a short mate check is enough before the best-move search
    maxMoves: materialPuzzle ? 2 : Number($<HTMLSelectElement>('depth').value),
    timeLimitMs: Number($<HTMLSelectElement>('time').value),
  };
  worker.postMessage(req);
}

function loadPuzzle(i: number): void {
  const p = PUZZLES[i];
  sample.value = String(i);
  fenInput.value = p.fen;
  $<HTMLSelectElement>('depth').value = String(Math.max(3, p.mateIn ?? 3));
  loadFen(fenInput.value);
  puzzleMateIn = p.mateIn ?? null;
  materialPuzzle = p.kind === 'material';
  const side = Position.fromFen(p.fen).turn === BLACK ? 'Black' : 'White';
  statusEl.textContent = materialPuzzle
    ? `${side} to move and win material.`
    : `${side} to move and mate in ${p.mateIn}.`;
}

sample.onchange = () => {
  if (sample.value !== 'custom') loadPuzzle(Number(sample.value));
};
$('next-puzzle').onclick = () => {
  const i = sample.value === 'custom' ? -1 : Number(sample.value);
  loadPuzzle((i + 1) % PUZZLES.length);
};
function randomPuzzle(): void {
  // avoid giving the same puzzle twice in a row
  const current = sample.value === 'custom' ? -1 : Number(sample.value);
  let i = Math.floor(Math.random() * PUZZLES.length);
  if (i === current) i = (i + 1) % PUZZLES.length;
  loadPuzzle(i);
}
$('random-puzzle').onclick = randomPuzzle;
$('banner-random').onclick = randomPuzzle;
fenInput.oninput = () => {
  sample.value = 'custom';
  puzzleMateIn = null;
  materialPuzzle = false;
  loadFen(fenInput.value);
};
boardView.onMove = playMove;
setupCustomize(() => boardView.repaint());
solveBtn.onclick = solve;
stopBtn.onclick = () => {
  worker?.terminate();
  worker = null;
  setRunning(false);
  statusEl.textContent = 'Stopped.';
};
$('reset').onclick = () => {
  loadFen(rootFen);
  statusEl.textContent = 'Ready.';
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

const firstTwo = PUZZLES.findIndex((p) => p.mateIn === 2);
loadPuzzle(Math.max(0, firstTwo));
