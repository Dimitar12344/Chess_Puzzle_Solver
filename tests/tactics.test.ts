import { optimalLine } from '../scripts/material-proof';
import { describe, expect, it } from 'vitest';
import { parseMove } from '../src/engine/notation';
import { TACTIC_DEPTH, WIN_MARGIN, gradeTactic, solveTactic, isMateScore, TacticSearch, describeGain, formatScore, materialBalance } from '../src/solver/tactics';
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
    const search = new TacticSearch();
    const best = search.search(fen, { maxDepth: TACTIC_DEPTH, timeLimitMs: Infinity });
    const margin = 200;
    // Every legal first move must be checked. Prune only once a defence
    // proves the move cannot come within the required margin.
    const { scores, complete } = search.scoreRootMoves(fen, TACTIC_DEPTH, undefined, Infinity, best.score - margin);
    expect(complete).toBe(true);
    expect(scores[0].uci).toBe(best.bestUci);
    expect(scores[0].score).toBe(best.score);
    expect(isMateScore(scores[0].score)).toBe(false);
    expect(scores[0].score - start).toBeGreaterThanOrEqual(WIN_MARGIN);
    expect(scores[0].score - scores[1].score).toBeGreaterThanOrEqual(margin);
  });
});

describe('playable material solutions', () => {
  it.each(TACTICS)('plays $name to a real gain after the defence ($fen)', ({ fen, target }) => {
    const pos = Position.fromFen(fen);
    const player = pos.turn;
    const start = materialBalance(pos, player);
    const result = solveTactic(fen);
    expect(result.gain).toBe(target);
    expect(optimalLine(fen, result.line, result.gain)).toBe(true);
    const key = parseMove(pos, result.best)!;
    expect(gradeTactic(fen, key)).toEqual(result.line.slice(1));
    for (const san of result.line) {
      const move = parseMove(pos, san);
      expect(move).not.toBeNull();
      expect(pos.makeMove(move!)).toBe(true);
    }
    expect(pos.turn).toBe(player);
    expect(pos.hasLegalMove()).toBe(true);
    expect(pos.isInsufficientMaterial()).toBe(false);
    expect(result.gain).toBe(materialBalance(pos, player) - start);
    expect(result.gain).toBeGreaterThanOrEqual(WIN_MARGIN);
  });
});
