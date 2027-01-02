/**
 * @file useDragAutoScroll hook (t91)
 * @description Scrolls a column's card list while a task is dragged near the
 * list's top or bottom edge (speeds and filter: src/lib/drag-autoscroll.ts).
 *
 * 📖 HTML5 drag events carry the pointer position only in `dragover`, so a
 * document-level listener records it, and an animation-frame loop applies the
 * filtered speed every frame (also while the pointer rests: the list keeps
 * scrolling). The loop runs only while a drag is active and stops at its end.
 * The task height is measured from the first card in the list. The area
 * under the list inside the column ("+ Add task") counts as the bottom edge.
 *
 * @functions
 *  → useDragAutoScroll: attach to the scrolling element of a column
 *
 * @exports useDragAutoScroll
 * @see src/lib/drag-autoscroll.ts
 * @see src/components/Column.tsx
 */

import { useEffect, type RefObject } from 'react';
import { autoScrollTarget, lowPass } from '../lib/drag-autoscroll';

const FALLBACK_TASK_HEIGHT = 60;

function taskHeightIn(scroller: HTMLElement): number {
  const card = scroller.querySelector<HTMLElement>('[data-task-id]');
  if (!card) return FALLBACK_TASK_HEIGHT;
  const style = getComputedStyle(card);
  const height = card.getBoundingClientRect().height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0);
  return height > 0 ? height : FALLBACK_TASK_HEIGHT;
}

export function useDragAutoScroll(scrollerRef: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!active || !scroller) return;
    let pointer: { x: number; y: number } | null = null;
    let speed = 0;
    let position = scroller.scrollTop;
    let last = performance.now();
    let frame = 0;
    const taskHeight = taskHeightIn(scroller);

    const onDragOver = (e: DragEvent) => { pointer = { x: e.clientX, y: e.clientY }; };
    document.addEventListener('dragover', onDragOver, true);

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const rect = scroller.getBoundingClientRect();
      const inside = pointer !== null && pointer.x >= rect.left && pointer.x <= rect.right;
      // 📖 The column (parent) reaches below the list: its "+ Add task" row
      // counts as the bottom edge too.
      const columnBottom = scroller.parentElement?.getBoundingClientRect().bottom ?? rect.bottom;
      const below = Math.max(rect.bottom, columnBottom);
      const target = inside ? autoScrollTarget(pointer!.y, rect.top, rect.bottom, taskHeight, below) : 0;
      speed = lowPass(speed, target, dt);
      // 📖 The user may scroll by hand meanwhile: follow the real position.
      if (Math.abs(scroller.scrollTop - position) > 1) position = scroller.scrollTop;
      if (Math.abs(speed) > 0.5) {
        const max = scroller.scrollHeight - scroller.clientHeight;
        position = Math.max(0, Math.min(max, position + speed * dt));
        scroller.scrollTop = position;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('dragover', onDragOver, true);
    };
  }, [scrollerRef, active]);
}
