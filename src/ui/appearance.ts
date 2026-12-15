export interface BoardTheme {
  id: string;
  name: string;
  light: string;
  dark: string;
}

export interface PieceSet {
  id: string;
  name: string;
}

export const THEMES: BoardTheme[] = [
  { id: 'wood', name: 'Wood', light: '#eedcb8', dark: '#b48a5e' },
  { id: 'green', name: 'Green', light: '#e8ecd0', dark: '#7a9a5c' },
  { id: 'blue', name: 'Blue', light: '#dfe7ee', dark: '#7f9bb3' },
  { id: 'slate', name: 'Slate', light: '#d8d8d4', dark: '#8b8b86' },
  { id: 'purple', name: 'Purple', light: '#e9e1f2', dark: '#9580b8' },
  { id: 'coral', name: 'Coral', light: '#f5e3d6', dark: '#cf8a6e' },
];

// how each set looks is in styles.css, under [data-pieces="..."]
export const PIECE_SETS: PieceSet[] = [
  { id: 'classic', name: 'Classic' },
  { id: 'newspaper', name: 'Newspaper' },
  { id: 'ivory', name: 'Ivory' },
  { id: 'letters', name: 'Letters' },
];

export interface Appearance {
  theme: string;
  pieces: string;
}

export const DEFAULTS: Appearance = { theme: 'wood', pieces: 'classic' };

const KEY = 'chess-solver:appearance';

// localStorage can hold anything, so fall back to defaults for unknown ids
export function sanitize(raw: unknown): Appearance {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    theme: THEMES.some((t) => t.id === r.theme) ? (r.theme as string) : DEFAULTS.theme,
    pieces: PIECE_SETS.some((p) => p.id === r.pieces) ? (r.pieces as string) : DEFAULTS.pieces,
  };
}

export function load(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Appearance {
  try {
    return sanitize(JSON.parse(storage?.getItem(KEY) ?? 'null'));
  } catch {
    return { ...DEFAULTS };
  }
}

export function save(a: Appearance, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(KEY, JSON.stringify(a));
  } catch {
    // storage can be full or blocked; the choice just won't persist
  }
}

export function apply(a: Appearance, root: HTMLElement = document.documentElement): void {
  const theme = THEMES.find((t) => t.id === a.theme) ?? THEMES[0];
  root.style.setProperty('--light', theme.light);
  root.style.setProperty('--dark', theme.dark);
  root.dataset.pieces = a.pieces;
}
