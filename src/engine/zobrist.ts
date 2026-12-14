// Zobrist keys, split into two int32 halves to avoid BigInt. Seeded so hashes are stable.

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) | 0;
  };
}

const rand = mulberry32(0xc0ffee);

function table(size: number): Int32Array {
  const t = new Int32Array(size);
  for (let i = 0; i < size; i++) t[i] = rand();
  return t;
}

// piece * 128 + square
export const Z_PIECE_LO = table(16 * 128);
export const Z_PIECE_HI = table(16 * 128);
export const Z_CASTLE_LO = table(16);
export const Z_CASTLE_HI = table(16);
export const Z_EP_LO = table(8);
export const Z_EP_HI = table(8);
export const Z_SIDE_LO = rand();
export const Z_SIDE_HI = rand();
