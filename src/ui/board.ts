import { BLACK, EMPTY, WHITE, pieceColor, pieceType, square } from '../engine/constants';
import { Position } from '../engine/position';

const GLYPHS = ['', '♟', '♞', '♝', '♜', '♛', '♚'];

export interface Highlight {
  from: number;
  to: number;
}

/** Renders a Position into a container as an 8x8 grid of squares. */
export class BoardView {
  flipped = false;

  constructor(private readonly root: HTMLElement) {}

  render(pos: Position, last?: Highlight): void {
    const frag = document.createDocumentFragment();
    const checkSq = pos.inCheck() ? pos.kings[pos.turn] : -1;
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const file = this.flipped ? 7 - col : col;
        const rank = this.flipped ? row : 7 - row;
        const sq = square(file, rank);
        const cell = document.createElement('div');
        cell.className = `sq ${(file + rank) % 2 ? 'light' : 'dark'}`;
        if (last && (sq === last.from || sq === last.to)) cell.classList.add('last');
        if (sq === checkSq) cell.classList.add('check');
        if (col === 0) cell.dataset.rank = String(rank + 1);
        if (row === 7) cell.dataset.file = 'abcdefgh'[file];

        const pc = pos.board[sq];
        if (pc !== EMPTY) {
          const span = document.createElement('span');
          span.className = `pc ${pieceColor(pc) === WHITE ? 'w' : 'b'}`;
          span.textContent = GLYPHS[pieceType(pc)];
          cell.append(span);
        }
        frag.append(cell);
      }
    }
    this.root.replaceChildren(frag);
    this.root.setAttribute('aria-label', `Chess board, ${pos.turn === BLACK ? 'black' : 'white'} to move`);
  }
}
