import {
  FLAG_CASTLE, KING, PAWN, PIECE_CHARS, fileOf, isCapture, moveFlags, moveFrom, movePromotion,
  moveTo, pieceType, rankOf, squareName,
} from './constants';
import { Position } from './position';

/** Long algebraic notation used by UCI engines, e.g. e2e4, e7e8q. */
export function toUci(m: number): string {
  const p = movePromotion(m);
  return squareName(moveFrom(m)) + squareName(moveTo(m)) + (p ? PIECE_CHARS[p] : '');
}

/** Standard algebraic notation (Nf3, exd5, O-O, e8=Q#) for a legal move in `pos`. */
export function toSan(pos: Position, m: number): string {
  const from = moveFrom(m);
  const to = moveTo(m);
  const type = pieceType(pos.board[from]);
  let san: string;

  if (moveFlags(m) & FLAG_CASTLE) {
    san = to > from ? 'O-O' : 'O-O-O';
  } else {
    san = '';
    if (type === PAWN) {
      if (isCapture(m)) san += 'abcdefgh'[fileOf(from)];
    } else {
      san += PIECE_CHARS[type].toUpperCase();
      // Disambiguate when another piece of the same type can reach the same square.
      const rivals = pos.legalMoves().filter(
        (o) => o !== m && moveTo(o) === to && moveFrom(o) !== from &&
          pieceType(pos.board[moveFrom(o)]) === type,
      );
      if (rivals.length && type !== KING) {
        const sameFile = rivals.some((o) => fileOf(moveFrom(o)) === fileOf(from));
        const sameRank = rivals.some((o) => rankOf(moveFrom(o)) === rankOf(from));
        if (!sameFile) san += 'abcdefgh'[fileOf(from)];
        else if (!sameRank) san += String(rankOf(from) + 1);
        else san += squareName(from);
      }
    }
    if (isCapture(m)) san += 'x';
    san += squareName(to);
    const promo = movePromotion(m);
    if (promo) san += '=' + PIECE_CHARS[promo].toUpperCase();
  }

  pos.makeMove(m);
  if (pos.inCheck()) san += pos.hasLegalMove() ? '+' : '#';
  pos.unmakeMove();
  return san;
}

/** Finds the legal move matching a UCI or SAN string, or null if there is none. */
export function parseMove(pos: Position, text: string): number | null {
  const clean = text.trim().replace(/[+#!?]/g, '').replace(/0/g, 'O');
  for (const m of pos.legalMoves()) {
    if (toUci(m) === clean.toLowerCase()) return m;
    if (toSan(pos, m).replace(/[+#]/g, '') === clean) return m;
  }
  return null;
}
