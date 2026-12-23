import { BLACK, EMPTY, WHITE, movePromotion, pieceColor, pieceType, square } from '../engine/constants';
import { Position } from '../engine/position';
import { findMove, targetsFrom } from './interaction';

// U+FE0E keeps phones and Windows from drawing these as emoji
const TEXT = '\uFE0E';
const SOLID = ['', '♟', '♞', '♝', '♜', '♛', '♚'].map((g) => g && g + TEXT);
const OUTLINE = ['', '♙', '♘', '♗', '♖', '♕', '♔'].map((g) => g && g + TEXT);
const LETTERS = ['', 'P', 'N', 'B', 'R', 'Q', 'K'];

// newspaper diagrams draw white as outlines and black as solid shapes
export function pieceGlyph(set: string | undefined, type: number, white: boolean): string {
  if (set === 'letters') return LETTERS[type];
  if (set === 'newspaper' && white) return OUTLINE[type];
  return SOLID[type];
}

export interface Highlight {
  from: number;
  to: number;
}

export interface Mark {
  sq: number;
  kind: 'good' | 'bad';
}

interface Drag {
  from: number;
  ghost: HTMLElement;
  piece: HTMLElement;
}

export class BoardView {
  flipped = false;
  onMove: ((move: number) => void) | null = null;
  locked = false; // true while the computer is thinking

  private pos: Position | null = null;
  private last?: Highlight;
  private mark?: Mark;
  private hint = -1;
  private selected = -1;
  private targets: number[] = [];
  private drag: Drag | null = null;

  constructor(private readonly root: HTMLElement) {
    root.addEventListener('pointerdown', (e) => this.pointerDown(e));
    window.addEventListener('pointermove', (e) => this.pointerMove(e));
    window.addEventListener('pointerup', (e) => this.pointerUp(e));
    window.addEventListener('pointercancel', () => this.endDrag());
  }

  render(pos: Position, last?: Highlight, mark?: Mark): void {
    this.endDrag();
    if (pos !== this.pos) this.hint = -1;
    this.pos = pos;
    this.last = last;
    this.mark = mark;
    this.selected = -1;
    this.targets = [];
    this.paint();
  }

  showHint(from: number): void {
    this.hint = from;
    this.selected = -1;
    this.targets = [];
    this.paint();
  }

  repaint(): void {
    this.paint();
  }

  private paint(): void {
    const pos = this.pos;
    if (!pos) return;
    const frag = document.createDocumentFragment();
    const checkSq = pos.inCheck() ? pos.kings[pos.turn] : -1;
    const canMove = this.onMove !== null && pos.hasLegalMove();

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const file = this.flipped ? 7 - col : col;
        const rank = this.flipped ? row : 7 - row;
        const sq = square(file, rank);
        const pc = pos.board[sq];
        const cell = document.createElement('div');
        cell.className = `sq ${(file + rank) % 2 ? 'light' : 'dark'}`;
        cell.dataset.sq = String(sq);
        if (this.last && (sq === this.last.from || sq === this.last.to)) cell.classList.add('last');
        if (sq === this.hint) cell.classList.add('hint');
        if (sq === checkSq) cell.classList.add('check');
        if (this.mark?.sq === sq) {
          cell.classList.add(this.mark.kind);
          const badge = document.createElement('i');
          badge.className = `badge ${this.mark.kind}`;
          badge.textContent = this.mark.kind === 'good' ? '✓' : '✕';
          badge.setAttribute('aria-label', this.mark.kind === 'good' ? 'Correct move' : 'Wrong move');
          cell.append(badge);
        }
        if (sq === this.selected) cell.classList.add('selected');
        if (col === 0) cell.dataset.rank = String(rank + 1);
        if (row === 7) cell.dataset.file = 'abcdefgh'[file];

        if (pc !== EMPTY) {
          const span = document.createElement('span');
          span.className = `pc ${pieceColor(pc) === WHITE ? 'w' : 'b'}`;
          if (canMove && pieceColor(pc) === pos.turn) span.classList.add('movable');
          span.textContent = pieceGlyph(document.documentElement.dataset.pieces, pieceType(pc), pieceColor(pc) === WHITE);
          cell.append(span);
        }
        if (this.targets.includes(sq)) {
          cell.classList.add(pc === EMPTY ? 'target' : 'capture');
          cell.append(Object.assign(document.createElement('i'), { className: 'dot' }));
        }
        frag.append(cell);
      }
    }
    this.root.replaceChildren(frag);
    this.root.setAttribute('aria-label', `Chess board, ${pos.turn === BLACK ? 'black' : 'white'} to move`);
  }

  private squareAt(x: number, y: number): number {
    const r = this.root.getBoundingClientRect();
    if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return -1;
    const col = Math.floor(((x - r.left) / r.width) * 8);
    const row = Math.floor(((y - r.top) / r.height) * 8);
    const file = this.flipped ? 7 - col : col;
    const rank = this.flipped ? row : 7 - row;
    return square(file, rank);
  }

  private pointerDown(e: PointerEvent): void {
    if (!this.pos || !this.onMove || this.locked || e.button > 0) return;
    const sq = this.squareAt(e.clientX, e.clientY);
    if (sq < 0) return;

    // second click of click-to-move
    if (this.selected !== -1 && this.targets.includes(sq)) {
      this.play(this.selected, sq);
      return;
    }

    const pc = this.pos.board[sq];
    const targets = pc !== EMPTY && pieceColor(pc) === this.pos.turn ? targetsFrom(this.pos, sq) : [];
    if (targets.length === 0) {
      this.select(-1, []);
      return;
    }
    this.select(sq, targets);

    const piece = this.root.querySelector<HTMLElement>(`[data-sq="${sq}"] .pc`);
    if (!piece) return;
    const ghost = piece.cloneNode(true) as HTMLElement;
    ghost.classList.add('ghost');
    ghost.style.fontSize = getComputedStyle(piece).fontSize;
    piece.classList.add('dragging');
    document.body.append(ghost);
    this.drag = { from: sq, ghost, piece };
    this.moveGhost(e);
    e.preventDefault();
  }

  private pointerMove(e: PointerEvent): void {
    if (this.drag) this.moveGhost(e);
  }

  private pointerUp(e: PointerEvent): void {
    if (!this.drag) return;
    const from = this.drag.from;
    this.endDrag();
    const to = this.squareAt(e.clientX, e.clientY);
    // dropping back on the same square keeps it selected for click-to-move
    if (to !== from && this.targets.includes(to)) this.play(from, to);
  }

  private moveGhost(e: PointerEvent): void {
    if (!this.drag) return;
    this.drag.ghost.style.left = `${e.clientX}px`;
    this.drag.ghost.style.top = `${e.clientY}px`;
  }

  private endDrag(): void {
    if (!this.drag) return;
    this.drag.ghost.remove();
    this.drag.piece.classList.remove('dragging');
    this.drag = null;
  }

  private select(sq: number, targets: number[]): void {
    if (sq === this.selected && targets.length === this.targets.length) return;
    this.selected = sq;
    this.targets = targets;
    this.paint();
  }

  private play(from: number, to: number): void {
    if (!this.pos || !this.onMove) return;
    const move = findMove(this.pos, from, to);
    this.select(-1, []);
    if (move === null) return;
    if (!movePromotion(move)) return this.onMove(move);
    const pos = this.pos;
    const dialog = document.getElementById('promotion') as HTMLDialogElement;
    const options = dialog.querySelector<HTMLElement>('.promotion-options')!;
    const set = document.documentElement.dataset.pieces;
    // Always show silhouettes, even when the board uses letter discs.
    options.dataset.pieces = set === 'letters' ? 'classic' : set ?? 'classic';
    const white = pos.turn === WHITE;
    for (const button of options.querySelectorAll('button')) {
      const piece = document.createElement('span');
      piece.className = white ? 'pc w' : 'pc b';
      piece.setAttribute('aria-hidden', 'true');
      piece.textContent = pieceGlyph(options.dataset.pieces, Number(button.value), white);
      button.replaceChildren(piece);
    }
    dialog.returnValue = '';
    dialog.onclose = () => {
      if (!dialog.returnValue || this.pos !== pos || this.locked) return;
      const choice = findMove(pos, from, to, Number(dialog.returnValue));
      if (choice !== null) this.onMove?.(choice);
    };
    dialog.showModal();
  }
}
