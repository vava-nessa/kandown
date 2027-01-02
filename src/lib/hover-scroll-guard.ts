/**
 * @file No hover-open while scrolling (t111)
 * @description Subtasks, DODs and questions open when the pointer hovers
 * them. While the user scrolls with the mouse wheel or trackpad, the list
 * slides under a pointer that stands still, so row after row opened and
 * closed again. Now a wheel event blocks hover-opening; it is allowed again
 * as soon as the mouse itself moves (its screen position changes). Browsers
 * also send mouse events after a scroll without any movement; those keep the
 * same screen position and do not end the block.
 *
 * @functions
 *  → hoverOpenAllowed: false between a wheel event and the next real mouse movement
 *  → resetHoverScrollGuard: test helper, back to the start state
 *
 * @exports hoverOpenAllowed, resetHoverScrollGuard
 * @see src/components/SubtaskItem.tsx
 */

let blocked = false;
let lastX: number | null = null;
let lastY: number | null = null;
let installed = false;

function onWheel(): void {
  blocked = true;
}

function onMouseMove(e: MouseEvent): void {
  if (e.screenX === lastX && e.screenY === lastY) return;
  const first = lastX === null;
  lastX = e.screenX;
  lastY = e.screenY;
  // 📖 The very first event only sets the start position (it may come from
  // the browser after a scroll, without any movement).
  if (!first) blocked = false;
}

function install(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('wheel', onWheel, { capture: true, passive: true });
  window.addEventListener('mousemove', onMouseMove, { capture: true, passive: true });
}

install();

/** 📖 True unless the user scrolled with wheel or trackpad and has not moved
 *  the mouse since. */
export function hoverOpenAllowed(): boolean {
  install();
  return !blocked;
}

export function resetHoverScrollGuard(): void {
  blocked = false;
  lastX = null;
  lastY = null;
}
