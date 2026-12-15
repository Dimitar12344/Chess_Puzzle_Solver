import { isCapture, moveTo, movePromotion, pieceType } from '../engine/constants';
import { toSan, toUci } from '../engine/notation';
import { Position } from '../engine/position';
import { MateTable } from './transposition';

// Mate search. Attacker nodes need one move that works, defender nodes need every
// reply to lose. Depth goes up one move at a time so the first hit is the shortest mate.

export interface MateOptions {
  maxMoves?: number;
  timeLimitMs?: number;
  findAllKeys?: boolean; // keep going after the first key, to catch cooks
  onProgress?: (p: MateProgress) => void;
}

export interface MateProgress {
  depth: number;
  nodes: number;
  elapsedMs: number;
}

export interface Variation {
  defence: string;
  line: string[];
  mateIn: number;
}

export interface MateResult {
  status: 'mate' | 'none' | 'timeout' | 'game-over';
  mateIn: number;
  keys: string[];
  keyUci: string[];
  line: string[];
  variations: Variation[];
  nodes: number;
  ttHits: number;
  elapsedMs: number;
  searchedDepth: number;
}

class Timeout extends Error {}

export class MateSolver {
  private pos!: Position;
  private tt = new MateTable(20);
  private nodes = 0;
  private deadline = Infinity;
  private start = 0;
  // defender moves that refuted something recently, indexed by depth
  private killers: number[][] = [];

  // `fen` is the position right after the attacker's move. Finds the shortest
  // forced mate, counting the move just played, up to `maxMoves`. `length` is 0
  // if there is none; `searched` is how far it got before running out of time.
  // Used to grade moves played on the board.
  mateAfterMove(fen: string, maxMoves: number, timeLimitMs = 3000): { length: number; searched: number } {
    this.pos = Position.fromFen(fen);
    this.tt.clear();
    this.nodes = 0;
    this.start = performance.now();
    this.deadline = this.start + timeLimitMs;
    this.killers = Array.from({ length: maxMoves + 2 }, () => []);
    let searched = 0;
    try {
      for (let n = 1; n <= maxMoves; n++) {
        if (this.defenderLoses(n)) return { length: n, searched: n };
        searched = n;
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
    }
    return { length: 0, searched };
  }

  solve(fen: string, opts: MateOptions = {}): MateResult {
    const maxMoves = opts.maxMoves ?? 5;
    this.pos = Position.fromFen(fen);
    this.tt.clear();
    this.nodes = 0;
    this.start = performance.now();
    this.deadline = opts.timeLimitMs ? this.start + opts.timeLimitMs : Infinity;
    this.killers = Array.from({ length: maxMoves + 2 }, () => []);

    const result: MateResult = {
      status: 'none', mateIn: 0, keys: [], keyUci: [], line: [], variations: [],
      nodes: 0, ttHits: 0, elapsedMs: 0, searchedDepth: 0,
    };

    const rootMoves = this.pos.legalMoves();
    if (rootMoves.length === 0) {
      result.status = 'game-over';
      return this.finish(result);
    }

    try {
      for (let n = 1; n <= maxMoves; n++) {
        opts.onProgress?.({ depth: n, nodes: this.nodes, elapsedMs: performance.now() - this.start });
        const keys: number[] = [];
        for (const m of this.orderAttacker(rootMoves, n)) {
          this.pos.makeMove(m);
          const wins = this.defenderLoses(n);
          this.pos.unmakeMove();
          if (wins) {
            keys.push(m);
            if (!opts.findAllKeys) break;
          }
        }
        result.searchedDepth = n;
        if (keys.length) {
          result.status = 'mate';
          result.mateIn = n;
          result.keys = keys.map((m) => toSan(this.pos, m));
          result.keyUci = keys.map(toUci);
          this.deadline = Infinity; // already solved, don't time out building the line
          result.line = this.principalLine(keys[0], n);
          result.variations = this.variations(keys[0], n);
          break;
        }
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      result.status = 'timeout';
    }
    return this.finish(result);
  }

  private finish(r: MateResult): MateResult {
    r.nodes = this.nodes;
    r.ttHits = this.tt.hits;
    r.elapsedMs = performance.now() - this.start;
    return r;
  }

  private tick(): void {
    if ((++this.nodes & 4095) === 0 && performance.now() > this.deadline) throw new Timeout();
  }

  private attackerMates(n: number): boolean {
    this.tick();
    const p = this.pos;
    const cached = this.tt.probe(p.hashLo, p.hashHi, n);
    if (cached !== null) return cached;

    let result = false;
    if (n === 1) {
      for (const m of p.pseudoMoves()) {
        if (!p.makeMove(m)) continue;
        const mate = p.inCheck() && !p.hasLegalMove();
        p.unmakeMove();
        if (mate) {
          result = true;
          break;
        }
      }
    } else {
      for (const m of this.orderAttacker(p.legalMoves(), n)) {
        p.makeMove(m);
        const wins = this.defenderLoses(n);
        p.unmakeMove();
        if (wins) {
          result = true;
          break;
        }
      }
    }
    this.tt.store(p.hashLo, p.hashHi, n, result);
    return result;
  }

  private defenderLoses(n: number): boolean {
    this.tick();
    const p = this.pos;
    const replies = p.legalMoves();
    if (replies.length === 0) return p.inCheck(); // stalemate doesn't count
    if (n === 1) return false;

    const killers = this.killers[n];
    replies.sort((a, b) => killerRank(killers, a) - killerRank(killers, b));
    for (const r of replies) {
      p.makeMove(r);
      const mated = this.attackerMates(n - 1);
      p.unmakeMove();
      if (!mated) {
        if (killers[0] !== r) {
          killers.unshift(r);
          if (killers.length > 2) killers.pop();
        }
        return false;
      }
    }
    return true;
  }

  // checks first (fewest replies first), then captures/promotions, then the rest
  private orderAttacker(moves: number[], n: number): number[] {
    const p = this.pos;
    const scored = moves.map((m) => {
      p.makeMove(m);
      const check = p.inCheck();
      const replies = check || n <= 2 ? p.legalMoves().length : 40;
      p.unmakeMove();
      if (replies === 0 && check) return { m, s: -1e6 };
      let s = replies;
      if (!check) s += 1000;
      if (isCapture(m)) s -= 10 * pieceType(p.board[moveTo(m)]);
      if (movePromotion(m)) s -= 50;
      return { m, s };
    });
    scored.sort((a, b) => a.s - b.s);
    return scored.map((x) => x.m);
  }

  private exactMate(max: number): number {
    for (let k = 1; k <= max; k++) if (this.attackerMates(k)) return k;
    return 0;
  }

  private principalLine(key: number, n: number): string[] {
    const p = this.pos;
    const line: string[] = [toSan(p, key)];
    p.makeMove(key);
    let played = 1;
    let remaining = n;
    while (remaining > 0) {
      const replies = p.legalMoves();
      if (replies.length === 0) break;
      // defender picks whatever survives longest
      let best = replies[0];
      let bestLen = -1;
      for (const r of replies) {
        p.makeMove(r);
        const len = this.exactMate(remaining - 1);
        p.unmakeMove();
        if (len > bestLen) {
          bestLen = len;
          best = r;
        }
      }
      line.push(toSan(p, best));
      p.makeMove(best);
      played++;
      remaining = bestLen;
      const next = this.mateMove(remaining);
      if (next === null) break;
      line.push(toSan(p, next));
      p.makeMove(next);
      played++;
    }
    for (let i = 0; i < played; i++) p.unmakeMove();
    return line;
  }

  private mateMove(n: number): number | null {
    const p = this.pos;
    for (const m of this.orderAttacker(p.legalMoves(), n)) {
      p.makeMove(m);
      const wins = this.defenderLoses(n);
      p.unmakeMove();
      if (wins) return m;
    }
    return null;
  }

  private variations(key: number, n: number): Variation[] {
    const p = this.pos;
    p.makeMove(key);
    const out: Variation[] = [];
    for (const r of p.legalMoves()) {
      const defence = toSan(p, r);
      p.makeMove(r);
      const len = this.exactMate(n - 1);
      const reply = this.mateMove(len);
      out.push({ defence, line: reply === null ? [] : [toSan(p, reply)], mateIn: len + 1 });
      p.unmakeMove();
    }
    p.unmakeMove();
    out.sort((a, b) => b.mateIn - a.mateIn || a.defence.localeCompare(b.defence));
    return out;
  }
}

function killerRank(killers: number[], m: number): number {
  const i = killers.indexOf(m);
  return i === -1 ? 10 : i;
}


export function solveMate(fen: string, opts?: MateOptions): MateResult {
  return new MateSolver().solve(fen, opts);
}
