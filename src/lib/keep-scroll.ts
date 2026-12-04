/**
 * @file Keep the scroll position while a view switches
 * @description Switching a text field from "Write" to "Preview" mounted the
 * read-only BlockNote view, which scrolled the task window by itself (about
 * 27px). The user wants no scrolling at all: for a short moment after the
 * switch, every scroll of the surrounding scroll container is put back.
 *
 * @functions
 *  → scrollParent — nearest ancestor that scrolls vertically
 *  → holdScroll   — keep its scrollTop for `ms` milliseconds
 * @exports scrollParent, holdScroll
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

/** 📖 Returns a function that stops holding early (used on unmount). */
export function holdScroll(container: HTMLElement, ms = 600): () => void {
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
  frame = requestAnimationFrame(tick);
  const timer = setTimeout(() => stop(), ms);
  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    container.removeEventListener('scroll', restore);
  }
  return stop;
}
