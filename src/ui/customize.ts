import { PIECE_SETS, THEMES, apply, load, save, type Appearance } from './appearance';
import { pieceGlyph } from './board';

const $ = (id: string) => document.getElementById(id) as HTMLElement;

// builds the board/piece pickers; onChange runs after every pick so the board can redraw
export function setupCustomize(onChange: () => void): void {
  let state: Appearance = load();
  const themesEl = $('themes');
  const setsEl = $('piece-sets');

  for (const t of THEMES) {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.title = t.name;
    b.setAttribute('aria-label', `${t.name} board`);
    b.dataset.id = t.id;
    b.style.setProperty('--sw-light', t.light);
    b.style.setProperty('--sw-dark', t.dark);
    b.append(...Array.from({ length: 4 }, () => document.createElement('span')));
    b.onclick = () => update({ theme: t.id });
    themesEl.append(b);
  }

  for (const p of PIECE_SETS) {
    const b = document.createElement('button');
    b.className = 'style-btn';
    b.dataset.id = p.id;
    // a white and a black knight drawn in that set's own style
    const preview = document.createElement('span');
    preview.className = 'pv';
    preview.dataset.pieces = p.id;
    for (const color of ['w', 'b'] as const) {
      const pc = document.createElement('span');
      pc.className = `pc ${color}`;
      pc.textContent = pieceGlyph(p.id, 2, color === 'w');
      preview.append(pc);
    }
    const label = document.createElement('small');
    label.textContent = p.name;
    b.append(preview, label);
    b.onclick = () => update({ pieces: p.id });
    setsEl.append(b);
  }

  function update(patch: Partial<Appearance>): void {
    state = { ...state, ...patch };
    save(state);
    sync();
    onChange();
  }

  function sync(): void {
    apply(state);
    for (const b of themesEl.querySelectorAll<HTMLElement>('.swatch')) {
      b.setAttribute('aria-pressed', String(b.dataset.id === state.theme));
    }
    for (const b of setsEl.querySelectorAll<HTMLElement>('.style-btn')) {
      b.setAttribute('aria-pressed', String(b.dataset.id === state.pieces));
    }
  }

  sync();
}
