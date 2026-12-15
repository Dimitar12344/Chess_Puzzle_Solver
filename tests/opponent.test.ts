import { describe, expect, it } from 'vitest';
import { parseMove, toSan } from '../src/engine/notation';
import { Position } from '../src/engine/position';
import { chooseReply } from '../src/solver/opponent';

function reply(fen: string): string | null {
  const pos = Position.fromFen(fen);
  const m = chooseReply(fen, { timeLimitMs: 4000 });
  return m === null ? null : toSan(pos, m);
}

function after(fen: string, ...moves: string[]): string {
  const pos = Position.fromFen(fen);
  for (const m of moves) pos.makeMove(parseMove(pos, m)!);
  return pos.toFen();
}

describe('computer opponent', () => {
  it('plays the only legal move', () => {
    expect(reply(after('5r1k/6pp/7N/8/2Q5/8/8/6K1 w - - 0 1', 'Qg8+'))).toBe('Rxg8');
  });

  it('returns null when the game is over', () => {
    expect(reply('R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1')).toBeNull();
  });

  it('takes its own mate in 1', () => {
    expect(reply('r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1')).toBe('Ra1#');
  });

  it('avoids a mate in 1 when it can', () => {
    // Black to move. White threatens Ra8#; ...g6 or ...h6 makes a flight square.
    const r = reply('6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1');
    expect(['g6', 'h6', 'g5', 'h5', 'f6', 'f5', 'Kf8']).toContain(r);
  });

  it('wins free material in a quiet position', () => {
    // Black can take the undefended white queen on d4.
    expect(reply('4k3/8/8/8/3Q4/8/3r4/4K3 b - - 0 1')).toBe('Rxd4');
  });

  it('holds out longest in a lost position', () => {
    // King and queen mate in 4: after Qe5 the computer should not walk into a quick mate.
    const fen = after('8/8/8/8/6k1/8/4K3/Q7 w - - 0 1', 'Qe5');
    const pos = Position.fromFen(fen);
    const m = chooseReply(fen, { timeLimitMs: 4000 })!;
    pos.makeMove(m);
    expect(pos.isCheckmate()).toBe(false);
  });
});
