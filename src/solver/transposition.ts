/**
 * Fixed-size transposition table for the mate solver, backed by one Int32Array.
 * Each slot stores the 64-bit position hash plus two bounds learned so far:
 *   mateIn:  smallest n proven to force mate (0 = unknown)
 *   noMate:  largest n proven NOT to force mate (0 = unknown)
 * Replacement is always-replace, which is simple and works well for mate search.
 */
export class MateTable {
  private readonly data: Int32Array;
  private readonly mask: number;
  hits = 0;

  constructor(log2Size = 20) {
    this.data = new Int32Array((1 << log2Size) * 4);
    this.mask = (1 << log2Size) - 1;
  }

  /** Returns true/false if the table already decides "mate in <= n", or null if unknown. */
  probe(lo: number, hi: number, n: number): boolean | null {
    const i = (lo & this.mask) * 4;
    const d = this.data;
    if (d[i] !== lo || d[i + 1] !== hi) return null;
    if (d[i + 2] !== 0 && d[i + 2] <= n) {
      this.hits++;
      return true;
    }
    if (d[i + 3] >= n) {
      this.hits++;
      return false;
    }
    return null;
  }

  store(lo: number, hi: number, n: number, mates: boolean): void {
    const i = (lo & this.mask) * 4;
    const d = this.data;
    if (d[i] !== lo || d[i + 1] !== hi) {
      d[i] = lo;
      d[i + 1] = hi;
      d[i + 2] = 0;
      d[i + 3] = 0;
    }
    if (mates) {
      if (d[i + 2] === 0 || n < d[i + 2]) d[i + 2] = n;
    } else if (n > d[i + 3]) {
      d[i + 3] = n;
    }
  }

  clear(): void {
    this.data.fill(0);
    this.hits = 0;
  }
}
