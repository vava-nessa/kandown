/**
 * @file useRubberBand hook (t91)
 * @description Rubber band at the ends of a horizontal scroll container and a
 * reliable settle on a whole column (math: src/lib/rubber-band.ts). Used by
 * the column strip in the open-task view.
 *
 * 📖 Performance: only ONE element moves (the strip's inner row, `content`),
 * through `transform: translate3d`, written at most once per animation frame.
 * The first version set a CSS variable on the scroll container, which made the
 * browser restyle every card of every column on each wheel event (it hung).
 *
 * 📖 Release: a spring pulls the stretch back every frame, also while the
 * wheel events keep coming, so there is no "release" timer that trackpad
 * momentum could keep re-arming. The visible offset follows the stretch
 * through a critically damped spring, so pulling again during the spring
 * back, or reversing, bends the motion instead of making a corner. When the stretch is gone, the strip settles on the nearest
 * whole column, because blocked wheel events can keep the browser's own
 * scroll snap from running. The same settle runs after any scroll that comes
 * to rest between two columns.
 *
 * @functions
 *  → useRubberBand: attach to a horizontal scroll container and its inner row
 *
 * @exports useRubberBand
 * @see src/lib/rubber-band.ts
 * @see src/components/TaskWorkspace.tsx
 */

import { useEffect, type RefObject } from 'react';
import { edgePull, followSpring, nearestSnap, rubberBandOffset, springBack } from '../lib/rubber-band';

/** Quiet time after the last scroll event before a stray position is settled. */
const SETTLE_DELAY_MS = 140;

export function useRubberBand(
  containerRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  enabled: boolean,
): void {
  useEffect(() => {
    const el = containerRef.current;
    const content = contentRef.current;
    if (!el || !content || !enabled) return;
    let pull = 0;
    // 📖 Visible offset and its speed (px, px/s), following the stretch.
    let shown = 0;
    let speed = 0;
    let frame = 0;
    let last = 0;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;

    const maxScroll = () => el.scrollWidth - el.clientWidth;
    const settle = () => {
      const target = nearestSnap(el.scrollLeft, el.clientWidth, maxScroll());
      if (Math.abs(el.scrollLeft - target) > 1) el.scrollTo({ left: target, behavior: 'smooth' });
    };
    const paint = () => {
      content.style.transform = shown === 0 ? '' : `translate3d(${-shown}px, 0, 0)`;
    };
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      pull = springBack(pull, dt);
      ({ x: shown, v: speed } = followSpring(shown, speed, rubberBandOffset(pull, el.clientWidth), dt));
      if (pull === 0 && Math.abs(shown) < 0.3 && Math.abs(speed) < 5) {
        shown = 0;
        speed = 0;
        paint();
        frame = 0;
        settle();
        return;
      }
      paint();
      frame = requestAnimationFrame(tick);
    };

    const onWheel = (e: WheelEvent) => {
      // 📖 Horizontal: trackpad swipe, or Shift+wheel on a mouse (some
      // browsers report that as deltaY).
      const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      const delta = horizontal ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (delta === 0) return;
      const next = edgePull(pull, delta, el.scrollLeft, maxScroll());
      // 📖 Still visibly stretched (springing back) and pushed outwards
      // again: keep the pull going from here instead of a fresh start.
      if (next === 0 && pull === 0) return;
      e.preventDefault();
      pull = next;
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };

    const onScroll = () => {
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        settleTimer = null;
        if (pull === 0) settle();
      }, SETTLE_DELAY_MS);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
      if (settleTimer) clearTimeout(settleTimer);
      content.style.transform = '';
    };
  }, [containerRef, contentRef, enabled]);
}
