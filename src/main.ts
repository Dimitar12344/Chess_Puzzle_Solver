import { BLACK, moveFrom, moveTo, squareName } from './engine/constants';
import { parseMove, toSan } from './engine/notation';
import { Position } from './engine/position';
import type { MateResult } from './solver/mate';
import { WIN_MARGIN, formatScore, materialBalance, type BestResult } from './solver/tactics';
import type { WorkerMessage, WorkerRequest } from './solver/worker';
import { BoardView, type Highlight, type Mark } from './ui/board';
import { setupCustomize } from './ui/customize';
import { PUZZLES, rating, tier, type Puzzle } from './ui/puzzles';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const boardView = new BoardView($('board'));
const sample = $<HTMLSelectElement>('sample');
const solveBtn = $<HTMLButtonElement>('solve');
const hintBtn = $<HTMLButtonElement>('hint');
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
  // Remaining moves in a verified tactic, discarded when the line changes.
  continuation?: string[];
}

// frames[0] is the puzzle, frames[k] is after k plies
let frames: Frame[] = [];
let frame = 0;
let worker: Worker | null = null;
let npcWorker: Worker | null = null;
let npcRequest = 0;
let puzzleMateIn: number | null = null;
let materialPuzzle = false;
let practice: Puzzle | null = null;
let rankedIndex = 0;
let gradeWorker: Worker | null = null;
let gradeRequest = 0;
const npcToggle = $<HTMLInputElement>('npc');

// Keep the selector and map in the same global difficulty order.
for (const i of PUZZLES.keys()) {
  sample.append(new Option(`#${i + 1}`, String(i)));
}

const practiceOption = new Option('New', 'practice');
practiceOption.hidden = practiceOption.disabled = true;
sample.append(practiceOption);

// Use positions rather than list numbers so progress survives puzzle reordering.
const storageKey = 'chess-solver:completed';
const completed = new Set<string>();
try {
  const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  if (Array.isArray(saved)) {
    const known = new Set(saved);
    for (const p of PUZZLES) if (known.has(p.fen)) completed.add(p.fen);
  }
} catch { /* Continue in memory when storage is unavailable. */ }

const stops = [[111,420],[192,376],[275,331],[199,284],[119,239],[190,194],[267,149],[197,104]];
function renderTrail(index: number): void {
  const progress = $<HTMLProgressElement>('progress');
  progress.max = PUZZLES.length;
  progress.value = completed.size;
  $('puzzle-count').textContent = `${completed.size} / ${PUZZLES.length} solved`;
  const active = practice ?? PUZZLES[index];
  $('tier').textContent = practice ? "Practice" : tier(active);
  $('difficulty').textContent = `${rating(active)}/10`;
  $('puzzle-name').textContent = active.name;
  const first = index - index % stops.length;
  const trail = $('trail');
  trail.replaceChildren();
  for (const [offset, [x, y]] of stops.entries()) {
    const i = first + offset;
    const puzzle = PUZZLES[i];
    if (!puzzle) break;
    const done = completed.has(puzzle.fen);
    const tile = document.createElement('button');
    tile.style.left = x / 4 + '%';
    tile.style.top = y / 4.8 + '%';
    tile.title = `Puzzle ${i + 1} · ${tier(puzzle)} · ${rating(puzzle)}/10 · ${puzzle.name}${done ? ' · Solved' : ''}`;
    tile.setAttribute('aria-label', tile.title);
    if (!practice && i === index) tile.setAttribute('aria-current', 'step');
    if (done) tile.classList.add('solved');
    tile.textContent = done ? '✓' : String(i + 1);
    tile.onclick = () => loadPuzzle(i);
    trail.append(tile);
  }
}

// puzzle positions are checked by the tests, so they always load
function loadFen(fen: string): void {
  const pos = Position.fromFen(fen);
  cancelReply();
  cancelSearch();
  frames = [{ pos }];
  frame = 0;
  resultEl.hidden = true;
  renderLine();
  draw();
}

function draw(): void {
  const f = frames[frame];
  boardView.render(f.pos, f.last, f.mark);
  showBanner(f.pos);
  updateHintButton();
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
    text = `Puzzle solved! +${gain / 100} material`;
  }
  bannerText.textContent = text;
  banner.hidden = !text;
}

function goTo(k: number): void {
  if (worker) return;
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
  const plan = frames[frame].continuation;
  const continuation = plan?.[0] === san ? plan.slice(1) : undefined;
  frames.push({ pos, last: { from: moveFrom(move), to: moveTo(move) }, san, move, continuation });
  frame = frames.length - 1;
  renderLine();
  draw();
}

// you play the side to move in the puzzle; the computer plays the other side
function playMove(move: number): void {
  cancelReply();
  resultEl.hidden = true;
  const playerSide = frames[0].pos.turn;
  const byPlayer = frames[frame].pos.turn === playerSide;
  addMove(move);
  const pos = frames[frame].pos;
  if (!byPlayer) {
    checkMaterialSolved();
    return;
  }
  // until the move is judged, keep the board locked so the computer doesn't reply to a wrong move
  if (materialPuzzle && !earlierMistake()) {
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
  return frames.slice(1, frame).some((f, i) => i % 2 === 0 && f.mark?.kind !== 'good');
}

function gradeMove(k: number, done: () => void): void {
  const f = frames[k];
  const budget = puzzleMateIn! - Math.floor(k / 2);
  const to = f.last!.to;
  if (f.pos.isCheckmate()) {
    setMark(k, { sq: to, kind: 'good' });
    statusEl.textContent = `Solved! Checkmate in ${Math.ceil(k / 2)}.`;
    stopTimer(true);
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
      setMark(k, { sq: to, kind: 'good' });
      statusEl.textContent = `Good move. Mate in ${msg.length - 1} after the reply.`;
    } else if (msg.searched >= msg.maxMoves) {
      setMark(k, { sq: to, kind: 'bad' });
      statusEl.textContent = 'That misses the mate target. Step back with ◀ and try again.';
    } else {
      // ran out of time before proving either way: leave it unmarked
      statusEl.textContent = 'Could not check that move in time.';
    }
    done();
  };
  const maxMoves = Math.max(1, budget);
  gradeWorker.postMessage({ type: 'grade', fen: f.pos.toFen(), maxMoves, id } satisfies WorkerRequest);
}

function gradeTactic(k: number, done: () => void): void {
  const f = frames[k];
  const to = f.last!.to;
  if (f.pos.isCheckmate()) {
    setMark(k, { sq: to, kind: 'good' });
    statusEl.textContent = 'Solved! Checkmate.';
    stopTimer(true);
    done();
    return;
  }
  function finish(continuation: string[] | null): void {
    if (continuation !== null && !f.pos.isStalemate() && !f.pos.isInsufficientMaterial()) {
      f.continuation = continuation;
      setMark(k, { sq: to, kind: 'good' });
      statusEl.textContent = 'Good move. Keep going until the material is won.';
    } else {
      setMark(k, { sq: to, kind: 'bad' });
      statusEl.textContent = 'There’s a stronger move. Step back and try again.';
    }
    done();
  }
  if (f.continuation) return finish(f.continuation);
  gradeWorker ??= makeWorker();
  const id = ++gradeRequest;
  setThinking(true, 'Checking your move.');
  gradeWorker.onmessage = (e: MessageEvent<WorkerMessage>) => {
    const msg = e.data;
    if (msg.type !== 'grade-tactic' || msg.id !== gradeRequest || id !== gradeRequest) return;
    setThinking(false);
    finish(msg.continuation);
  };
  gradeWorker.postMessage({ type: 'grade-tactic', fen: frames[k - 1].pos.toFen(), move: f.move!, id } satisfies WorkerRequest);
}

function checkMaterialSolved(): void {
  if (!materialWon()) return;
  statusEl.textContent = 'Solved! You won the material.';
  stopTimer(true);
}

function materialWon(): boolean {
  if (!materialPuzzle || frame < 2 || earlierMistake()) return false;
  const start = frames[0].pos;
  const target = (practice ?? PUZZLES[rankedIndex]).target ?? WIN_MARGIN;
  const pos = frames[frame].pos;
  return pos.turn === start.turn && pos.hasLegalMove() && !pos.isInsufficientMaterial()
    && materialBalance(pos, start.turn) - materialBalance(start, start.turn) >= target;
}

function setMark(k: number, mark: Mark): void {
  if (!frames[k]) return;
  frames[k].mark = mark;
  if (k === frame) draw();
}

function requestReply(): void {
  const id = ++npcRequest;
  const planned = frames[frame].continuation?.[0];
  if (planned) {
    const move = parseMove(frames[frame].pos, planned);
    if (move !== null) {
      setThinking(true);
      setTimeout(() => finishReply(id, move), 450);
      return;
    }
  }
  npcWorker ??= makeWorker();
  const fen = frames[frame].pos.toFen();
  const started = performance.now();
  setThinking(true);
  npcWorker.onmessage = (e: MessageEvent<WorkerMessage>) => {
    const msg = e.data;
    if (msg.type !== 'reply' || msg.id !== npcRequest) return;
    // short pause so the reply doesn't appear at the same instant as your move
    const wait = Math.max(0, 450 - (performance.now() - started));
    setTimeout(() => finishReply(id, msg.move), wait);
  };
  npcWorker.postMessage({ type: 'reply', fen, id } satisfies WorkerRequest);
}

function finishReply(id: number, move: number | null): void {
  if (id !== npcRequest) return;
  setThinking(false);
  if (move !== null) addMove(move);
  checkMaterialSolved();
}

function cancelReply(): void {
  if (boardView.locked) {
    npcWorker?.terminate();
    gradeWorker?.terminate();
    npcWorker = gradeWorker = null;
  }
  npcRequest++;
  gradeRequest++;
  setThinking(false);
}

function setThinking(on: boolean, text = 'Computer is thinking…'): void {
  boardView.locked = on || !!worker;
  const el = $('thinking');
  el.textContent = text;
  el.hidden = !on;
  updateHintButton();
}

function makeWorker(): Worker {
  const task = new Worker(new URL('./solver/worker.ts', import.meta.url), { type: 'module' });
  task.addEventListener('message', (e: MessageEvent<WorkerMessage>) => {
    if (e.data.type !== 'error') return;
    if (task === worker) cancelSearch();
    else cancelReply();
    statusEl.textContent = `Error: ${e.data.message}`;
  });
  return task;
}

function buildFrames(line: string[]): void {
  const pos = frames[frame].pos.clone();
  frames.length = frame + 1;
  if (materialPuzzle && frames[frame].pos.turn === frames[0].pos.turn) frames[frame].continuation = line;
  for (const text of line) {
    const m = parseMove(pos, text);
    if (m === null) break;
    const san = toSan(pos, m);
    pos.makeMove(m);
    frames.push({ pos: pos.clone(), last: { from: moveFrom(m), to: moveTo(m) }, san });
  }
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

  stats.innerHTML = '';
  for (const [k, v] of [
    ['Nodes', r.nodes.toLocaleString()],
    ['TT hits', r.ttHits.toLocaleString()],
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
  statusEl.textContent = `Step through the solution or reset to try again.`;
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
  ]) {
    stats.append(Object.assign(document.createElement('dt'), { textContent: k }));
    stats.append(Object.assign(document.createElement('dd'), { textContent: v }));
  }
  statusEl.textContent = 'Step through the line or play your own moves on the board.';
  buildFrames(r.line);
  renderLine();
  draw();
}

function updateHintButton(): void {
  hintBtn.disabled = boardView.locked || !banner.hidden || frames[frame]?.pos.turn !== frames[0]?.pos.turn;
}

function showHint(san?: string): void {
  const move = san ? parseMove(frames[frame].pos, san) : null;
  if (move === null) {
    statusEl.textContent = 'No hint available for this position.';
    return;
  }
  const from = moveFrom(move);
  boardView.showHint(from);
  statusEl.textContent = `Try the piece on ${squareName(from)}.`;
}

function cancelSearch(): void {
  worker?.terminate();
  worker = null;
  solveBtn.disabled = false;
  stopBtn.disabled = true;
  boardView.locked = false;
  updateHintButton();
}

function solve(hintOnly = false): void {
  if (hintOnly && frames[frame].continuation?.length) {
    showHint(frames[frame].continuation![0]);
    return;
  }
  cancelReply();
  const fen = frames[frame].pos.toFen();
  const task = makeWorker();
  worker = task;
  solveBtn.disabled = true;
  stopBtn.disabled = false;
  boardView.locked = true;
  updateHintButton();
  statusEl.textContent = hintOnly ? 'Finding a hint.' : 'Searching.';
  task.onmessage = (e: MessageEvent<WorkerMessage>) => {
    if (task !== worker) return;
    const msg = e.data;
    if (msg.type === 'progress') {
      if (hintOnly) return;
      statusEl.textContent = `Trying mate in ${msg.progress.depth}.`;
    } else if (msg.type === 'result') {
      if (hintOnly) {
        cancelSearch();
        return showHint(msg.result.keys[0]);
      }
      if (msg.result.status === 'none' || msg.result.status === 'timeout') {
        task.postMessage({ type: 'best', fen, material: false } satisfies WorkerRequest);
        return;
      }
      cancelSearch();
      if (msg.result.status === 'mate') stopTimer();
      showResult(msg.result);
    } else if (msg.type === 'best') {
      cancelSearch();
      if (hintOnly) return showHint(msg.result.best);
      if (msg.result.status === 'ok') stopTimer();
      showBest(msg.result);
    }
  };
  const req: WorkerRequest = materialPuzzle
    ? { type: 'best', fen, material: true }
    : { type: 'solve', fen, maxMoves: puzzleMateIn!, timeLimitMs: frame === 0 ? 0 : 4000 };
  task.postMessage(req);
}

const timerEl = $('timer');
let timerStart = 0;
let timerHandle: number | null = null;

function formatTime(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function startTimer(): void {
  stopTimer();
  timerStart = performance.now();
  timerEl.textContent = '0:00';
  timerEl.classList.remove('done');
  timerHandle = window.setInterval(() => {
    timerEl.textContent = formatTime(performance.now() - timerStart);
  }, 250);
}

function stopTimer(finished = false): void {
  if (finished && !practice && timerHandle !== null) {
    const index = Number(sample.value);
    completed.add(PUZZLES[index].fen);
    try { localStorage.setItem(storageKey, JSON.stringify([...completed])); } catch { /* Session only. */ }
    renderTrail(index);
  }
  if (timerHandle !== null) {
    clearInterval(timerHandle);
    timerHandle = null;
    timerEl.textContent = formatTime(performance.now() - timerStart);
    timerEl.classList.toggle('done', finished);
  }
}

function loadPuzzle(i: number, fresh: Puzzle | null = null): void {
  rankedIndex = i;
  practice = fresh;
  const p = fresh ?? PUZZLES[i];
  sample.value = fresh ? 'practice' : String(i);
  renderTrail(i);
  puzzleMateIn = p.mateIn ?? null;
  materialPuzzle = p.kind === 'material';
  loadFen(p.fen);
  const side = frames[0].pos.turn === BLACK ? 'Black' : 'White';
  $('side').classList.toggle('black', side === 'Black');
  statusEl.textContent = `${side} to move.` + (practice ? ' Verified by Stockfish.' : '');
  startTimer();
}

const dialog = $<HTMLDialogElement>('generator');
const mode = $<HTMLSelectElement>('gen-mode');
const start = $<HTMLButtonElement>('gen-start');
const message = $('gen-status');
const seen = new Set(PUZZLES.map(p => p.fen.split(' ')[0]));
let lastMode = mode.value;
let generator: Worker | null = null;
let deadline: number | undefined;

function stopGeneration(): void {
  clearTimeout(deadline);
  generator?.terminate();
  generator = null;
  start.disabled = mode.disabled = false;
}

function generate(): void {
  stopGeneration();
  message.textContent = 'Starting Stockfish…';
  start.disabled = mode.disabled = true;
  try {
    const worker = new Worker(new URL('./solver/generate-worker.ts', import.meta.url), { type: 'module' });
    generator = worker;
    const fail = (reason: string) => {
      if (generator !== worker) return;
      stopGeneration();
      message.textContent = reason;
    };
    worker.onerror = () => fail('Unable to load the generator. Check your connection and retry.');
    deadline = window.setTimeout(() => fail('No verified position found in time. Try again.'), 45000);
    worker.onmessage = ({ data }) => {
      if (generator !== worker) return;
      if (data.error) return fail(data.error);
      if (data.status) { message.textContent = data.status; return; }
      stopGeneration();
      lastMode = mode.value;
      seen.add(data.puzzle.fen.split(' ')[0]);
      dialog.close();
      loadPuzzle(rankedIndex, { ...data.puzzle, estimate: data.score });
    };
    worker.postMessage({
      mode: mode.value, excluded: [...seen],
      engineUrl: new URL('engine/stockfish-18-lite-single.js', document.baseURI).href,
    });
  } catch {
    stopGeneration();
    message.textContent = 'This browser could not start the generator.';
  }
}

$('generate').onclick = () => {
  message.textContent = 'Stockfish checks each position before you play.';
  dialog.showModal();
};
start.onclick = generate;
dialog.oncancel = stopGeneration;
$('gen-cancel').onclick = () => { stopGeneration(); dialog.close(); };

sample.onchange = () => {
  loadPuzzle(Number(sample.value));
};
function nextPuzzle(): void {
  if (practice) {
    mode.value = lastMode;
    dialog.showModal();
    generate();
    return;
  }
  loadPuzzle((rankedIndex + 1) % PUZZLES.length);
}
$('next-puzzle').onclick = nextPuzzle;
$('banner-next').onclick = nextPuzzle;
function randomPuzzle(): void {
  // avoid giving the same puzzle twice in a row
  const current = rankedIndex;
  let i = Math.floor(Math.random() * PUZZLES.length);
  if (i === current) i = (i + 1) % PUZZLES.length;
  loadPuzzle(i);
}
$('random-puzzle').onclick = randomPuzzle;
$('banner-random').onclick = randomPuzzle;
boardView.onMove = playMove;
setupCustomize(() => boardView.repaint());
const settings = $<HTMLDetailsElement>('customize');
document.addEventListener('pointerdown', e => {
  if (!settings.contains(e.target as Node)) settings.open = false;
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') settings.open = false;
});
solveBtn.onclick = () => solve();
stopBtn.onclick = () => {
  cancelSearch();
  statusEl.textContent = 'Stopped.';
};
$('reset').onclick = () => loadPuzzle(rankedIndex, practice);
hintBtn.onclick = () => solve(true);
$('prev').onclick = () => goTo(frame - 1);
$('next').onclick = () => goTo(frame + 1);
$('flip').onclick = () => {
  boardView.flipped = !boardView.flipped;
  draw();
};
document.addEventListener('keydown', (e) => {
  if (dialog.open || e.target instanceof HTMLSelectElement || $('promotion').hasAttribute('open')) return;
  if (e.key === 'ArrowLeft') goTo(frame - 1);
  if (e.key === 'ArrowRight') goTo(frame + 1);
});

// Resume at the easiest unfinished puzzle, or start over after completing the ladder.
loadPuzzle(Math.max(0, PUZZLES.findIndex(p => !completed.has(p.fen))));
