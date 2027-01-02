/**
 * @file Keep the scroll position while a view switches
 * @description Switching a text field from "Write" to "Preview" mounted the
 * read-only BlockNote view, which scrolled the task window by itself (about
 * 27px). The user wants no scrolling at all: for a short moment after the
 * switch, every scroll of the surrounding scroll container is put back.
 *
 * 📖 t111: the same happens when a subtask, DOD or question opens or closes
 * (its panel mounts editors); there the hold ends at the first user scroll.
 *
 * @functions
 *  → scrollParent — nearest ancestor that scrolls vertically
 *  → holdScroll   — keep its scrollTop for `ms` milliseconds
 * @exports scrollParent, holdScroll, HoldScrollOptions
 */

export function scrollParent(element: HTMLElement | null): HTMLElement | null {
  let node = element?.parentElement ?? null;
  while (node) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node;
    node = node.parentElement;
  }
  return null;
}

/** 📖 t111: `releaseOnUserInput` stops holding as soon as the user scrolls
 *  (wheel, trackpad, touch, keys, scrollbar), so only scrolling the page does
 *  by itself is undone, never the user's own. */
export interface HoldScrollOptions {
  releaseOnUserInput?: boolean;
}

const USER_SCROLL_EVENTS = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;

/** 📖 Returns a function that stops holding early (used on unmount). */
export function holdScroll(container: HTMLElement, ms = 600, options: HoldScrollOptions = {}): () => void {
  const top = container.scrollTop;
  const restore = () => {
    if (container.scrollTop !== top) container.scrollTop = top;
  };
  let frame = 0;
  const tick = () => {
    restore();
    frame = requestAnimationFrame(tick);
  };
  container.addEventListener('scroll', restore);
  if (options.releaseOnUserInput) {
    for (const type of USER_SCROLL_EVENTS) window.addEventListener(type, stop, { capture: true, passive: true });
  }
  frame = requestAnimationFrame(tick);
  const timer = setTimeout(() => stop(), ms);
  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    container.removeEventListener('scroll', restore);
    if (options.releaseOnUserInput) {
      for (const type of USER_SCROLL_EVENTS) window.removeEventListener(type, stop, { capture: true });
    }
  }
  return stop;
}
