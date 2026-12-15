import { describe, expect, it } from 'vitest';
import { TACTIC_DEPTH, TacticSearch, describeGain, formatScore, materialBalance } from '../src/solver/tactics';
import { Position } from '../src/engine/position';
import { TACTICS } from '../src/ui/generated-tactics';

const best = (fen: string) => new TacticSearch().search(fen, { maxDepth: 6, timeLimitMs: 3000 });

describe('tactic search', () => {
  it('finds a knight fork', () => {
    const r = best('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1');
    expect(r.best).toBe('Nc7+');
    expect(r.line).toContain('Nxa8');
  });

  it('finds a skewer', () => {
    expect(best('8/8/8/q3k3/8/8/8/R3K3 w - - 0 1').best).toBe('Rxa5+');
  });

  it('takes a hanging piece', () => {
    const r = best('4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1');
    expect(r.best).toBe('Qxd5');
    expect(r.gain).toBeGreaterThanOrEqual(300);
  });

  it('reports mate scores when mate is forced', () => {
    const r = best('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
    expect(r.best).toBe('Ra8#');
    expect(r.verdict).toBe('forces mate in 1');
    expect(formatScore(r.score)).toBe('#1');
  });

  it('keeps the balance in the starting position', () => {
    const r = best('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(Math.abs(r.score)).toBeLessThan(100);
  });

  it('describes gains in plain words', () => {
    expect(describeGain(400)).toBe('wins material (+4)');
    expect(describeGain(10)).toBe('keeps the balance');
  });
});

describe('win-material puzzles', () => {
  it('has a good number of them', () => {
    expect(TACTICS.length).toBeGreaterThanOrEqual(40);
  });

  // every puzzle: exactly one move is clearly best and it wins at least 2 points
  it.each(TACTICS.map((p) => [p.name, p.fen] as const))('%s has one clear winning move (%s)', (_name, fen) => {
    const pos = Position.fromFen(fen);
    const start = materialBalance(pos, pos.turn);
    const { scores, complete } = new TacticSearch().scoreRootMoves(fen, TACTIC_DEPTH, undefined, 8000);
    expect(complete).toBe(true);
    expect(scores[0].score - start).toBeGreaterThanOrEqual(200);
    expect(scores[0].score - scores[1].score).toBeGreaterThanOrEqual(200);
  });
});
