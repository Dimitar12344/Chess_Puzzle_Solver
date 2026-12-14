import {
  BISHOP, BISHOP_DIRS, BLACK, CASTLE_BK, CASTLE_BQ, CASTLE_MASK, CASTLE_WK, CASTLE_WQ, Color,
  EMPTY, FLAG_CAPTURE, FLAG_CASTLE, FLAG_DOUBLE_PUSH, FLAG_EN_PASSANT, KING, KING_OFFSETS, KNIGHT,
  KNIGHT_OFFSETS, PAWN, PIECE_CHARS, QUEEN, ROOK, ROOK_DIRS, WHITE, encodeMove, fileOf, makePiece,
  moveFlags, moveFrom, movePromotion, moveTo, onBoard, parseSquare, pieceChar, pieceColor,
  pieceType, rankOf, square, squareName,
} from './constants';
import {
  Z_CASTLE_HI, Z_CASTLE_LO, Z_EP_HI, Z_EP_LO, Z_PIECE_HI, Z_PIECE_LO, Z_SIDE_HI, Z_SIDE_LO,
} from './zobrist';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

interface Undo {
  move: number;
  captured: number;
  castling: number;
  epSquare: number;
  halfmove: number;
  hashLo: number;
  hashHi: number;
}

export class FenError extends Error {}

/**
 * Mutable chess position on a 0x88 board with incremental Zobrist hashing.
 * makeMove/unmakeMove are designed for search: no allocation on the hot path
 * beyond the undo record.
 */
export class Position {
  board = new Uint8Array(128);
  turn: Color = WHITE;
  castling = 0;
  epSquare = -1;
  halfmove = 0;
  fullmove = 1;
  kings: [number, number] = [-1, -1];
  hashLo = 0;
  hashHi = 0;
  private history: Undo[] = [];

  static fromFen(fen: string): Position {
    const p = new Position();
    p.loadFen(fen);
    return p;
  }

  clone(): Position {
    return Position.fromFen(this.toFen());
  }

  loadFen(fen: string): void {
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 4) throw new FenError('FEN needs at least 4 fields');
    const [placement, side, castle, ep, half = '0', full = '1'] = parts;

    this.board.fill(EMPTY);
    this.kings = [-1, -1];
    const rows = placement.split('/');
    if (rows.length !== 8) throw new FenError('FEN board must have 8 ranks');
    for (let r = 0; r < 8; r++) {
      let file = 0;
      for (const ch of rows[r]) {
        if (/[1-8]/.test(ch)) {
          file += Number(ch);
          continue;
        }
        const type = PIECE_CHARS.indexOf(ch.toLowerCase());
        if (type <= 0 || file > 7) throw new FenError(`Bad FEN character '${ch}'`);
        const color: Color = ch === ch.toUpperCase() ? WHITE : BLACK;
        const sq = square(file, 7 - r);
        this.board[sq] = makePiece(type, color);
        if (type === KING) {
          if (this.kings[color] !== -1) throw new FenError('More than one king per side');
          this.kings[color] = sq;
        }
        file++;
      }
      if (file !== 8) throw new FenError(`Rank ${8 - r} does not have 8 squares`);
    }
    if (this.kings[WHITE] === -1 || this.kings[BLACK] === -1) {
      throw new FenError('Each side needs exactly one king');
    }

    if (side !== 'w' && side !== 'b') throw new FenError('Side to move must be w or b');
    this.turn = side === 'w' ? WHITE : BLACK;

    this.castling = 0;
    if (castle !== '-') {
      for (const ch of castle) {
        const bit = { K: CASTLE_WK, Q: CASTLE_WQ, k: CASTLE_BK, q: CASTLE_BQ }[ch];
        if (!bit) throw new FenError(`Bad castling field '${castle}'`);
        this.castling |= bit;
      }
    }
    // Drop rights that the piece placement contradicts, so search never castles illegally.
    const wK = this.board[4] === makePiece(KING, WHITE);
    const bK = this.board[116] === makePiece(KING, BLACK);
    if (!wK || this.board[7] !== makePiece(ROOK, WHITE)) this.castling &= ~CASTLE_WK;
    if (!wK || this.board[0] !== makePiece(ROOK, WHITE)) this.castling &= ~CASTLE_WQ;
    if (!bK || this.board[119] !== makePiece(ROOK, BLACK)) this.castling &= ~CASTLE_BK;
    if (!bK || this.board[112] !== makePiece(ROOK, BLACK)) this.castling &= ~CASTLE_BQ;

    this.epSquare = ep === '-' ? -1 : parseSquare(ep);
    if (ep !== '-' && this.epSquare === -1) throw new FenError(`Bad en passant square '${ep}'`);
    this.halfmove = Number(half) || 0;
    this.fullmove = Number(full) || 1;
    this.history = [];
    this.computeHash();

    if (this.isAttacked(this.kings[this.turn ^ 1], this.turn)) {
      throw new FenError('The side not to move is in check');
    }
  }

  toFen(): string {
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) {
      let row = '';
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const pc = this.board[square(f, r)];
        if (pc === EMPTY) {
          empty++;
        } else {
          if (empty) row += empty;
          empty = 0;
          row += pieceChar(pc);
        }
      }
      if (empty) row += empty;
      rows.push(row);
    }
    let castle = '';
    if (this.castling & CASTLE_WK) castle += 'K';
    if (this.castling & CASTLE_WQ) castle += 'Q';
    if (this.castling & CASTLE_BK) castle += 'k';
    if (this.castling & CASTLE_BQ) castle += 'q';
    return [
      rows.join('/'),
      this.turn === WHITE ? 'w' : 'b',
      castle || '-',
      this.epSquare === -1 ? '-' : squareName(this.epSquare),
      this.halfmove,
      this.fullmove,
    ].join(' ');
  }

  private computeHash(): void {
    let lo = 0;
    let hi = 0;
    for (let sq = 0; sq < 128; sq++) {
      if (!onBoard(sq) || this.board[sq] === EMPTY) continue;
      const i = this.board[sq] * 128 + sq;
      lo ^= Z_PIECE_LO[i];
      hi ^= Z_PIECE_HI[i];
    }
    lo ^= Z_CASTLE_LO[this.castling];
    hi ^= Z_CASTLE_HI[this.castling];
    if (this.epSquare !== -1) {
      lo ^= Z_EP_LO[fileOf(this.epSquare)];
      hi ^= Z_EP_HI[fileOf(this.epSquare)];
    }
    if (this.turn === BLACK) {
      lo ^= Z_SIDE_LO;
      hi ^= Z_SIDE_HI;
    }
    this.hashLo = lo;
    this.hashHi = hi;
  }

  private togglePiece(piece: number, sq: number): void {
    const i = piece * 128 + sq;
    this.hashLo ^= Z_PIECE_LO[i];
    this.hashHi ^= Z_PIECE_HI[i];
  }

  /** True if `sq` is attacked by any piece of color `by`. */
  isAttacked(sq: number, by: Color): boolean {
    const b = this.board;
    // Pawns: look backwards from the target along the attacker's capture diagonals.
    const pawn = makePiece(PAWN, by);
    const back = by === WHITE ? -16 : 16;
    if (onBoard(sq + back - 1) && b[sq + back - 1] === pawn) return true;
    if (onBoard(sq + back + 1) && b[sq + back + 1] === pawn) return true;

    const knight = makePiece(KNIGHT, by);
    for (const o of KNIGHT_OFFSETS) {
      const t = sq + o;
      if (onBoard(t) && b[t] === knight) return true;
    }
    const king = makePiece(KING, by);
    for (const o of KING_OFFSETS) {
      const t = sq + o;
      if (onBoard(t) && b[t] === king) return true;
    }
    const queen = makePiece(QUEEN, by);
    const bishop = makePiece(BISHOP, by);
    for (const d of BISHOP_DIRS) {
      for (let t = sq + d; onBoard(t); t += d) {
        const pc = b[t];
        if (pc === EMPTY) continue;
        if (pc === bishop || pc === queen) return true;
        break;
      }
    }
    const rook = makePiece(ROOK, by);
    for (const d of ROOK_DIRS) {
      for (let t = sq + d; onBoard(t); t += d) {
        const pc = b[t];
        if (pc === EMPTY) continue;
        if (pc === rook || pc === queen) return true;
        break;
      }
    }
    return false;
  }

  inCheck(color: Color = this.turn): boolean {
    return this.isAttacked(this.kings[color], (color ^ 1) as Color);
  }

  /** Pseudo-legal moves: may leave own king in check. Filtered by legalMoves(). */
  pseudoMoves(capturesOnly = false): number[] {
    const moves: number[] = [];
    const b = this.board;
    const us = this.turn;
    const them = (us ^ 1) as Color;

    for (let from = 0; from < 128; from++) {
      if (!onBoard(from)) {
        from += 7;
        continue;
      }
      const pc = b[from];
      if (pc === EMPTY || pieceColor(pc) !== us) continue;
      const type = pieceType(pc);

      if (type === PAWN) {
        const fwd = us === WHITE ? 16 : -16;
        const startRank = us === WHITE ? 1 : 6;
        const promoRank = us === WHITE ? 6 : 1;
        const promotes = rankOf(from) === promoRank;
        const one = from + fwd;
        if (!capturesOnly || promotes) {
          if (onBoard(one) && b[one] === EMPTY) {
            if (promotes) {
              for (const pr of [QUEEN, ROOK, BISHOP, KNIGHT]) moves.push(encodeMove(from, one, 0, pr));
            } else {
              moves.push(encodeMove(from, one));
              const two = one + fwd;
              if (rankOf(from) === startRank && b[two] === EMPTY) {
                moves.push(encodeMove(from, two, FLAG_DOUBLE_PUSH));
              }
            }
          }
        }
        for (const side of [-1, 1]) {
          const to = one + side;
          if (!onBoard(to)) continue;
          if (b[to] !== EMPTY && pieceColor(b[to]) === them) {
            if (promotes) {
              for (const pr of [QUEEN, ROOK, BISHOP, KNIGHT]) {
                moves.push(encodeMove(from, to, FLAG_CAPTURE, pr));
              }
            } else {
              moves.push(encodeMove(from, to, FLAG_CAPTURE));
            }
          } else if (to === this.epSquare) {
            moves.push(encodeMove(from, to, FLAG_CAPTURE | FLAG_EN_PASSANT));
          }
        }
        continue;
      }

      if (type === KNIGHT || type === KING) {
        const offsets = type === KNIGHT ? KNIGHT_OFFSETS : KING_OFFSETS;
        for (const o of offsets) {
          const to = from + o;
          if (!onBoard(to)) continue;
          const t = b[to];
          if (t === EMPTY) {
            if (!capturesOnly) moves.push(encodeMove(from, to));
          } else if (pieceColor(t) === them) {
            moves.push(encodeMove(from, to, FLAG_CAPTURE));
          }
        }
        if (type === KING && !capturesOnly) this.castleMoves(from, moves);
        continue;
      }

      const dirs = type === BISHOP ? BISHOP_DIRS : type === ROOK ? ROOK_DIRS : [...BISHOP_DIRS, ...ROOK_DIRS];
      for (const d of dirs) {
        for (let to = from + d; onBoard(to); to += d) {
          const t = b[to];
          if (t === EMPTY) {
            if (!capturesOnly) moves.push(encodeMove(from, to));
            continue;
          }
          if (pieceColor(t) === them) moves.push(encodeMove(from, to, FLAG_CAPTURE));
          break;
        }
      }
    }
    return moves;
  }

  private castleMoves(from: number, moves: number[]): void {
    const us = this.turn;
    const them = (us ^ 1) as Color;
    const b = this.board;
    const kingSide = us === WHITE ? CASTLE_WK : CASTLE_BK;
    const queenSide = us === WHITE ? CASTLE_WQ : CASTLE_BQ;
    if (!(this.castling & (kingSide | queenSide))) return;
    if (this.isAttacked(from, them)) return;
    if (this.castling & kingSide && b[from + 1] === EMPTY && b[from + 2] === EMPTY &&
        !this.isAttacked(from + 1, them) && !this.isAttacked(from + 2, them)) {
      moves.push(encodeMove(from, from + 2, FLAG_CASTLE));
    }
    if (this.castling & queenSide && b[from - 1] === EMPTY && b[from - 2] === EMPTY &&
        b[from - 3] === EMPTY && !this.isAttacked(from - 1, them) && !this.isAttacked(from - 2, them)) {
      moves.push(encodeMove(from, from - 2, FLAG_CASTLE));
    }
  }

  /** Plays a pseudo-legal move. Returns false (and undoes it) if it leaves the mover in check. */
  makeMove(m: number): boolean {
    const b = this.board;
    const from = moveFrom(m);
    const to = moveTo(m);
    const flags = moveFlags(m);
    const promo = movePromotion(m);
    const piece = b[from];
    const us = this.turn;

    let captured = b[to];
    let capSq = to;
    if (flags & FLAG_EN_PASSANT) {
      capSq = to + (us === WHITE ? -16 : 16);
      captured = b[capSq];
    }

    this.history.push({
      move: m, captured, castling: this.castling, epSquare: this.epSquare,
      halfmove: this.halfmove, hashLo: this.hashLo, hashHi: this.hashHi,
    });

    if (captured !== EMPTY) {
      this.togglePiece(captured, capSq);
      b[capSq] = EMPTY;
    }
    this.togglePiece(piece, from);
    b[from] = EMPTY;
    const placed = promo ? makePiece(promo, us) : piece;
    b[to] = placed;
    this.togglePiece(placed, to);

    if (flags & FLAG_CASTLE) {
      const rookFrom = to > from ? to + 1 : to - 2;
      const rookTo = to > from ? to - 1 : to + 1;
      const rook = b[rookFrom];
      this.togglePiece(rook, rookFrom);
      b[rookFrom] = EMPTY;
      b[rookTo] = rook;
      this.togglePiece(rook, rookTo);
    }
    if (pieceType(piece) === KING) this.kings[us] = to;

    this.hashLo ^= Z_CASTLE_LO[this.castling];
    this.hashHi ^= Z_CASTLE_HI[this.castling];
    this.castling &= CASTLE_MASK[from] & CASTLE_MASK[to];
    this.hashLo ^= Z_CASTLE_LO[this.castling];
    this.hashHi ^= Z_CASTLE_HI[this.castling];

    if (this.epSquare !== -1) {
      this.hashLo ^= Z_EP_LO[fileOf(this.epSquare)];
      this.hashHi ^= Z_EP_HI[fileOf(this.epSquare)];
    }
    this.epSquare = flags & FLAG_DOUBLE_PUSH ? (from + to) >> 1 : -1;
    if (this.epSquare !== -1) {
      this.hashLo ^= Z_EP_LO[fileOf(this.epSquare)];
      this.hashHi ^= Z_EP_HI[fileOf(this.epSquare)];
    }

    this.halfmove = pieceType(piece) === PAWN || captured !== EMPTY ? 0 : this.halfmove + 1;
    if (us === BLACK) this.fullmove++;
    this.turn = (us ^ 1) as Color;
    this.hashLo ^= Z_SIDE_LO;
    this.hashHi ^= Z_SIDE_HI;

    if (this.isAttacked(this.kings[us], this.turn)) {
      this.unmakeMove();
      return false;
    }
    return true;
  }

  unmakeMove(): void {
    const u = this.history.pop();
    if (!u) throw new Error('unmakeMove with empty history');
    const b = this.board;
    const m = u.move;
    const from = moveFrom(m);
    const to = moveTo(m);
    const flags = moveFlags(m);
    this.turn = (this.turn ^ 1) as Color;
    const us = this.turn;

    const moved = b[to];
    b[from] = movePromotion(m) ? makePiece(PAWN, us) : moved;
    b[to] = EMPTY;
    if (u.captured !== EMPTY) {
      const capSq = flags & FLAG_EN_PASSANT ? to + (us === WHITE ? -16 : 16) : to;
      b[capSq] = u.captured;
    }
    if (flags & FLAG_CASTLE) {
      const rookFrom = to > from ? to + 1 : to - 2;
      const rookTo = to > from ? to - 1 : to + 1;
      b[rookFrom] = b[rookTo];
      b[rookTo] = EMPTY;
    }
    if (pieceType(b[from]) === KING) this.kings[us] = from;

    this.castling = u.castling;
    this.epSquare = u.epSquare;
    this.halfmove = u.halfmove;
    this.hashLo = u.hashLo;
    this.hashHi = u.hashHi;
    if (us === BLACK) this.fullmove--;
  }

  legalMoves(): number[] {
    const out: number[] = [];
    for (const m of this.pseudoMoves()) {
      if (this.makeMove(m)) {
        this.unmakeMove();
        out.push(m);
      }
    }
    return out;
  }

  /** True if the side to move has at least one legal move. Stops at the first one found. */
  hasLegalMove(): boolean {
    for (const m of this.pseudoMoves()) {
      if (this.makeMove(m)) {
        this.unmakeMove();
        return true;
      }
    }
    return false;
  }

  isCheckmate(): boolean {
    return this.inCheck() && !this.hasLegalMove();
  }

  isStalemate(): boolean {
    return !this.inCheck() && !this.hasLegalMove();
  }

  /** Bare kings, K+minor vs K, or K+B vs K+B with same-colored bishops. */
  isInsufficientMaterial(): boolean {
    const minors: { type: number; sqColor: number }[] = [];
    for (let sq = 0; sq < 128; sq++) {
      if (!onBoard(sq)) continue;
      const t = pieceType(this.board[sq]);
      if (t === EMPTY || t === KING) continue;
      if (t !== KNIGHT && t !== BISHOP) return false;
      minors.push({ type: t, sqColor: (fileOf(sq) + rankOf(sq)) & 1 });
    }
    if (minors.length <= 1) return true;
    return minors.every((p) => p.type === BISHOP && p.sqColor === minors[0].sqColor);
  }

  /** True if the current position occurred earlier in this line since the last irreversible move. */
  isRepetition(): boolean {
    const h = this.history;
    for (let i = h.length - 2, n = 2; i >= 0 && n <= this.halfmove; i -= 2, n += 2) {
      if (h[i].hashLo === this.hashLo && h[i].hashHi === this.hashHi) return true;
    }
    return false;
  }

  get ply(): number {
    return this.history.length;
  }
}
