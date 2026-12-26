import { FLAG_CASTLE, FLAG_EN_PASSANT, fileOf, isCapture, moveFlags, moveFrom, moveTo, rankOf } from '../engine/constants';

export interface Travel {
  move: number;
  reverse?: boolean;
  drop?: { x: number; y: number };
}

export function motionPlan({ move, reverse }: Travel) {
  const from = moveFrom(move), to = moveTo(move);
  const paths = [{ from, to }];
  if (moveFlags(move) & FLAG_CASTLE) {
    const short = to > from;
    paths.push({ from: from + (short ? 3 : -4), to: from + (short ? 1 : -1) });
  }
  const captured = moveFlags(move) & FLAG_EN_PASSANT ? from + fileOf(to) - fileOf(from) : to;
  return {
    paths: reverse ? paths.map(p => ({ from: p.to, to: p.from })) : paths,
    captured: isCapture(move) ? captured : null,
  };
}

// Keep the actual destination pieces in the board for immediate hit testing.
// Only the temporary sprites move. A redraw removes them along with the old squares.
export function prepareMotion(board: HTMLElement, travel: Travel) {
  if (!board.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const { paths, captured } = motionPlan(travel);
  const cell = (sq: number) => board.querySelector<HTMLElement>(`[data-sq="${sq}"]`)!;
  const piece = (sq: number) => cell(sq).querySelector<HTMLElement>('.pc')!;
  const clone = (sq: number) => {
    const copy = piece(sq).cloneNode(true) as HTMLElement;
    copy.style.opacity = '';
    return copy;
  };
  const sprites = paths.map(p => clone(p.from));
  const victim = captured !== null && !travel.reverse ? clone(captured) : null;

  return () => {
    const { from, to } = paths[0];
    const distance = Math.hypot(fileOf(from) - fileOf(to), rankOf(from) - rankOf(to));
    const duration = travel.drop ? 95 : Math.round(145 + Math.min(7, distance) * 14);
    const timing: KeyframeAnimationOptions = { duration, fill: 'forwards', easing: 'cubic-bezier(.22,.65,.3,1)' };
    if (victim && captured !== null) {
      victim.classList.add('fading');
      victim.setAttribute('aria-hidden', 'true');
      cell(captured).append(victim);
      victim.animate([{ opacity: 1 }, { opacity: 0 }], timing).onfinish = () => victim.remove();
    } else if (captured !== null && travel.reverse) {
      piece(captured).animate([{ opacity: 0 }, { opacity: 1 }], { duration });
    }

    paths.forEach((path, index) => {
      const destination = cell(path.to);
      const target = piece(path.to);
      const origin = cell(path.from).getBoundingClientRect();
      const end = destination.getBoundingClientRect();
      const drop = index === 0 ? travel.drop : undefined;
      const dx = drop ? drop.x - end.left - end.width / 2 : origin.left - end.left;
      const dy = drop ? drop.y - end.top - end.height / 2 : origin.top - end.top;
      const sprite = sprites[index];
      sprite.classList.remove('dragging', 'movable');
      sprite.classList.add('travelling');
      sprite.setAttribute('aria-hidden', 'true');
      destination.classList.add('in-flight');
      destination.append(sprite);
      const animation = sprite.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${drop ? 1.1 : 1})` },
        { transform: 'translate(0, 0) scale(1)' },
      ], timing);
      target.style.opacity = '0';
      animation.onfinish = animation.oncancel = () => {
        target.style.opacity = '';
        destination.classList.remove('in-flight');
        sprite.remove();
      };
    });
  };
}
