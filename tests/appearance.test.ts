import { describe, expect, it } from 'vitest';
import { DEFAULTS, PIECE_SETS, THEMES, load, sanitize, save } from '../src/ui/appearance';
import { pieceGlyph } from '../src/ui/board';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('appearance', () => {
  it('remembers the chosen board and pieces', () => {
    const store = memoryStorage();
    save({ theme: 'blue', pieces: 'ivory' }, store);
    expect(load(store)).toEqual({ theme: 'blue', pieces: 'ivory' });
  });

  it('falls back to defaults for missing, broken or unknown values', () => {
    expect(load(memoryStorage())).toEqual(DEFAULTS);
    const broken = { getItem: () => '{not json' };
    expect(load(broken)).toEqual(DEFAULTS);
    expect(sanitize({ theme: 'neon', pieces: 'emoji' })).toEqual(DEFAULTS);
    expect(sanitize({ theme: 'green' })).toEqual({ theme: 'green', pieces: 'classic' });
  });

  it('has unique ids for every theme and piece set', () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    expect(new Set(PIECE_SETS.map((p) => p.id)).size).toBe(PIECE_SETS.length);
  });

  it('picks glyphs per piece set', () => {
    const KNIGHT = 2;
    expect(pieceGlyph('classic', KNIGHT, true)).toBe('♞︎');
    expect(pieceGlyph('newspaper', KNIGHT, true)).toBe('♘︎');
    expect(pieceGlyph('newspaper', KNIGHT, false)).toBe('♞︎');
    expect(pieceGlyph('letters', KNIGHT, false)).toBe('N');
  });
});
