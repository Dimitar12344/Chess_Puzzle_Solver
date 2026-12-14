// 0x88 board: sq = rank * 16 + file. sq & 0x88 is nonzero when off the board.
// piece = type | (color << 3)
// move = from | to << 7 | promo << 14 | flags << 17

export type Color = 0 | 1;
export const WHITE: Color = 0;
export const BLACK: Color = 1;

export const EMPTY = 0;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

export const FLAG_CAPTURE = 1;
export const FLAG_DOUBLE_PUSH = 2;
export const FLAG_EN_PASSANT = 4;
export const FLAG_CASTLE = 8;

export const CASTLE_WK = 1;
export const CASTLE_WQ = 2;
export const CASTLE_BK = 4;
export const CASTLE_BQ = 8;

export const KNIGHT_OFFSETS = [-33, -31, -18, -14, 14, 18, 31, 33];
export const KING_OFFSETS = [-17, -16, -15, -1, 1, 15, 16, 17];
export const BISHOP_DIRS = [-17, -15, 15, 17];
export const ROOK_DIRS = [-16, -1, 1, 16];
export const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

export const makePiece = (type: number, color: Color): number => type | (color << 3);
export const pieceType = (piece: number): number => piece & 7;
export const pieceColor = (piece: number): Color => (piece >> 3) as Color;

export const onBoard = (sq: number): boolean => (sq & 0x88) === 0;
export const fileOf = (sq: number): number => sq & 7;
export const rankOf = (sq: number): number => sq >> 4;
export const square = (file: number, rank: number): number => rank * 16 + file;

export function squareName(sq: number): string {
  return 'abcdefgh'[fileOf(sq)] + String(rankOf(sq) + 1);
}

export function parseSquare(name: string): number {
  if (!/^[a-h][1-8]$/.test(name)) return -1;
  return square(name.charCodeAt(0) - 97, name.charCodeAt(1) - 49);
}

export function encodeMove(from: number, to: number, flags = 0, promotion = 0): number {
  return from | (to << 7) | (promotion << 14) | (flags << 17);
}
export const moveFrom = (m: number): number => m & 127;
export const moveTo = (m: number): number => (m >> 7) & 127;
export const movePromotion = (m: number): number => (m >> 14) & 7;
export const moveFlags = (m: number): number => (m >> 17) & 15;
export const isCapture = (m: number): boolean => (moveFlags(m) & FLAG_CAPTURE) !== 0;

export const PIECE_CHARS = ' pnbrqk';

export function pieceChar(piece: number): string {
  const c = PIECE_CHARS[pieceType(piece)];
  return pieceColor(piece) === WHITE ? c.toUpperCase() : c;
}

// rights left after a move touches this square
export const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[0] = 15 & ~CASTLE_WQ; // a1
CASTLE_MASK[7] = 15 & ~CASTLE_WK; // h1
CASTLE_MASK[4] = 15 & ~(CASTLE_WK | CASTLE_WQ); // e1
CASTLE_MASK[112] = 15 & ~CASTLE_BQ; // a8
CASTLE_MASK[119] = 15 & ~CASTLE_BK; // h8
CASTLE_MASK[116] = 15 & ~(CASTLE_BK | CASTLE_BQ); // e8
